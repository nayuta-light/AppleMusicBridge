using System.Collections.Concurrent;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace AppleMusicBridge;

internal static class Program
{
    private const string MutexName = @"Local\AppleMusicNCMBridge_v1";
    private const string BaseUrl = "http://127.0.0.1:19688";
    private const string BridgeVersion = "1.0.4";

    private static readonly HttpClient SharedHttp = new(new SocketsHttpHandler
    {
        AutomaticDecompression = DecompressionMethods.All,
        PooledConnectionLifetime = TimeSpan.FromMinutes(5)
    })
    {
        Timeout = TimeSpan.FromSeconds(8)
    };

    private static readonly ConcurrentDictionary<string, byte[]> CoverCache = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, string> LyricEnrichCache = new(StringComparer.Ordinal);

    private static readonly byte[] KrcKey =
        [0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69];

    static Program()
    {
        SharedHttp.DefaultRequestHeaders.UserAgent.ParseAdd(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36");
    }

    private sealed record KrcLineDto(int time, int duration, string orig, string trans, string phonetic);

    private static string CleanTitleForSearch(string title)
    {
        if (string.IsNullOrWhiteSpace(title)) return "";
        var s = Regex.Replace(title, @"\s*[\(\[（【](?:feat\.?|ft\.?|with)[^\)\]）】]*[\)\]）】]", "", RegexOptions.IgnoreCase);
        return s.Trim();
    }

    private static string CleanTitleAggressive(string title)
    {
        var s = CleanTitleForSearch(title);
        if (string.IsNullOrWhiteSpace(s)) return "";
        // Strip common edition/remaster tags in parentheses/brackets while preserving live/remix/acoustic/cover/instrumental tags
        s = Regex.Replace(
            s,
            @"\s*[\(\[（【](?![^\)\]）】]*(?:live|remix|acoustic|cover|instrumental|伴奏|现场|翻唱))[^\)\]）】]*(?:remaster(?:ed)?|deluxe|expanded|anniversary|special\s+edition|single\s+version|album\s+version|radio\s+edit|bonus\s+track|explicit|clean|mono|stereo|original\s+motion\s+picture\s+soundtrack|from\s+[""'“‘])[^\)\]）】]*[\)\]）】]",
            "",
            RegexOptions.IgnoreCase);
        // Strip trailing dash edition suffixes
        s = Regex.Replace(
            s,
            @"\s+[-–—]\s+(?:single|ep|radio\s+edit|(?:20\d{2}|19\d{2})\s+remaster(?:ed)?(?:\s+version)?|remaster(?:ed)?(?:\s+(?:20\d{2}|19\d{2}|\d{4}))?(?:\s+version)?|deluxe(?:\s+edition)?|expanded(?:\s+edition)?|anniversary(?:\s+edition)?|album\s+version|single\s+version)\s*$",
            "",
            RegexOptions.IgnoreCase);
        return Regex.Replace(s, @"\s+", " ").Trim();
    }

    private static string CleanPrimaryArtist(string artist)
    {
        if (string.IsNullOrWhiteSpace(artist)) return "";
        return artist.Split(['&', ',', '、', '/', ';'], StringSplitOptions.RemoveEmptyEntries)
            .Select(a => a.Trim())
            .FirstOrDefault(a => a.Length > 0) ?? artist.Trim();
    }

    private static string NormalizeToken(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        var lower = text.ToLowerInvariant();
        return Regex.Replace(lower, @"[\s\p{P}\p{S}]+", "");
    }

    private static string RemoveDiacritics(string text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        var mapped = text
            .Replace('ð', 'd').Replace('Ð', 'D')
            .Replace('đ', 'd').Replace('Đ', 'D')
            .Replace('ø', 'o').Replace('Ø', 'O')
            .Replace("ß", "ss");
        var norm = mapped.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(norm.Length);
        foreach (var ch in norm)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark)
            {
                sb.Append(ch);
            }
        }
        return sb.ToString().Normalize(NormalizationForm.FormC);
    }

    private static bool TitleLooksMatch(string queryTitle, string candTitle)
    {
        var nq = NormalizeToken(CleanTitleForSearch(queryTitle));
        var nc = NormalizeToken(CleanTitleForSearch(candTitle));
        if (string.IsNullOrEmpty(nq) || string.IsNullOrEmpty(nc)) return false;
        if (nc.Contains(nq, StringComparison.Ordinal) || nq.Contains(nc, StringComparison.Ordinal)) return true;
        var nqd = NormalizeToken(RemoveDiacritics(CleanTitleForSearch(queryTitle)));
        var ncd = NormalizeToken(RemoveDiacritics(CleanTitleForSearch(candTitle)));
        return !string.IsNullOrEmpty(nqd) && !string.IsNullOrEmpty(ncd) &&
               (ncd.Contains(nqd, StringComparison.Ordinal) || nqd.Contains(ncd, StringComparison.Ordinal));
    }

    private static async Task<List<KrcLineDto>> FetchKugouKrcAsync(string rawTitle, string rawArtist, double durationSec)
    {
        var list = new List<KrcLineDto>();
        try
        {
            var title = CleanTitleForSearch(rawTitle);
            var artist = CleanPrimaryArtist(rawArtist);
            var kw = string.IsNullOrEmpty(artist) ? title : $"{artist} {title}";
            var lowerQueryTitle = title.ToLowerInvariant();
            var wantsRemix = lowerQueryTitle.Contains("remix");
            var wantsLive = lowerQueryTitle.Contains("live") || lowerQueryTitle.Contains("现场");

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            async Task<List<KrcLineDto>> TryFetchKugouWithTitleAsync(string queryTitle)
            {
                var result = new List<KrcLineDto>();
                var title = queryTitle.Trim();
                if (string.IsNullOrEmpty(title)) return result;
                var artist = CleanPrimaryArtist(rawArtist);
                var kw = string.IsNullOrEmpty(artist) ? title : $"{artist} {title}";
                var lowerQueryTitle = title.ToLowerInvariant();
                var wantsRemix = lowerQueryTitle.Contains("remix");
                var wantsLive = lowerQueryTitle.Contains("live") || lowerQueryTitle.Contains("现场");

                var searchUrl = $"http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword={Uri.EscapeDataString(kw)}&page=1&pagesize=6&showtype=1";
                var searchJson = await SharedHttp.GetStringAsync(searchUrl, cts.Token);
                using var searchDoc0 = JsonDocument.Parse(searchJson);
                JsonElement infoEl = default;
                var hasInfo = searchDoc0.RootElement.TryGetProperty("data", out var dataEl0) &&
                              dataEl0.TryGetProperty("info", out infoEl) &&
                              infoEl.ValueKind == JsonValueKind.Array &&
                              infoEl.GetArrayLength() > 0;
                JsonDocument? retrySearchDoc = null;
                if (!hasInfo)
                {
                    var asciiKw = RemoveDiacritics(kw);
                    if (!string.IsNullOrEmpty(asciiKw) && !asciiKw.Equals(kw, StringComparison.Ordinal))
                    {
                        var retryUrl = $"http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword={Uri.EscapeDataString(asciiKw)}&page=1&pagesize=6&showtype=1";
                        var retryJson = await SharedHttp.GetStringAsync(retryUrl, cts.Token);
                        retrySearchDoc = JsonDocument.Parse(retryJson);
                        hasInfo = retrySearchDoc.RootElement.TryGetProperty("data", out var dataEl1) &&
                                  dataEl1.TryGetProperty("info", out infoEl) &&
                                  infoEl.ValueKind == JsonValueKind.Array &&
                                  infoEl.GetArrayLength() > 0;
                    }
                    if (!hasInfo)
                    {
                        retrySearchDoc?.Dispose();
                        return result;
                    }
                }
                using var _cleanupRetryDoc = retrySearchDoc;

                string? bestHash = null;
                int bestDurMs = 0;
                int bestScore = int.MinValue;
                var normTitle = NormalizeToken(title);
                var normArtist = NormalizeToken(artist);

                foreach (var item in infoEl.EnumerateArray())
                {
                    var hash = item.TryGetProperty("hash", out var hp) ? hp.GetString() : null;
                    if (string.IsNullOrEmpty(hash)) continue;
                    var fname = item.TryGetProperty("filename", out var fp) ? (fp.GetString() ?? "") : "";
                    var songName = item.TryGetProperty("songname", out var sp) ? (sp.GetString() ?? "") : fname;
                    var singerName = item.TryGetProperty("singername", out var sgp) ? (sgp.GetString() ?? "") : "";
                    var dur = item.TryGetProperty("duration", out var dp) ? dp.GetInt32() : 0;

                    var fnameLower = fname.ToLowerInvariant();
                    var titleMatched = TitleLooksMatch(title, songName) ||
                                       (!string.IsNullOrEmpty(normTitle) &&
                                        (NormalizeToken(songName).Contains(normTitle, StringComparison.Ordinal) ||
                                         NormalizeToken(fname).Contains(normTitle, StringComparison.Ordinal)));
                    if (!titleMatched) continue;

                    var score = 40;
                    if (!string.IsNullOrEmpty(normArtist) &&
                        (NormalizeToken(singerName).Contains(normArtist, StringComparison.Ordinal) ||
                         NormalizeToken(fname).Contains(normArtist, StringComparison.Ordinal)))
                    {
                        score += 35;
                    }
                    if (durationSec > 0 && dur > 0)
                    {
                        var diff = Math.Abs(dur - durationSec);
                        if (diff <= 6) score += 25;
                        else if (diff > 18) score -= 25;
                    }
                    if (fnameLower.Contains("伴奏") || fnameLower.Contains("instrumental")) score -= 80;
                    if (!wantsRemix && fnameLower.Contains("remix")) score -= 45;
                    if (!wantsLive && (fnameLower.Contains("live") || fnameLower.Contains("颁奖") || fnameLower.Contains("现场"))) score -= 45;

                    if (score > bestScore)
                    {
                        bestScore = score;
                        bestHash = hash;
                        bestDurMs = Math.Max(0, dur) * 1000;
                    }
                }

                if (string.IsNullOrEmpty(bestHash) || bestScore < 40) return result;

                var candKw = string.IsNullOrEmpty(artist) ? title : $"{artist} - {title}";
                var candUrl = $"http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword={Uri.EscapeDataString(candKw)}&duration={bestDurMs}&hash={bestHash}";
                var candJson = await SharedHttp.GetStringAsync(candUrl, cts.Token);
                using var candDoc = JsonDocument.Parse(candJson);
                if (!candDoc.RootElement.TryGetProperty("candidates", out var candsEl) ||
                    candsEl.ValueKind != JsonValueKind.Array ||
                    candsEl.GetArrayLength() == 0)
                {
                    return result;
                }

                JsonElement chosenCand = candsEl[0];
                var bestCandScore = int.MinValue;
                foreach (var c in candsEl.EnumerateArray())
                {
                    var cScore = c.TryGetProperty("score", out var scp) && scp.ValueKind == JsonValueKind.Number ? scp.GetInt32() : 0;
                    var hasLang = c.TryGetProperty("language", out var lp) && lp.ValueKind == JsonValueKind.String && !string.IsNullOrEmpty(lp.GetString());
                    var rank = cScore + (hasLang ? 20 : 0);
                    if (rank > bestCandScore)
                    {
                        bestCandScore = rank;
                        chosenCand = c;
                    }
                }

                var cid = chosenCand.TryGetProperty("id", out var idp) ? idp.ToString() : "";
                var ckey = chosenCand.TryGetProperty("accesskey", out var akp) ? akp.GetString() : "";
                if (string.IsNullOrEmpty(cid) || string.IsNullOrEmpty(ckey)) return result;

                var dlUrl = $"http://lyrics.kugou.com/download?ver=1&client=pc&id={Uri.EscapeDataString(cid)}&accesskey={Uri.EscapeDataString(ckey)}&fmt=krc&charset=utf8";
                var dlJson = await SharedHttp.GetStringAsync(dlUrl, cts.Token);
                using var dlDoc = JsonDocument.Parse(dlJson);
                if (!dlDoc.RootElement.TryGetProperty("content", out var contentEl) ||
                    contentEl.ValueKind != JsonValueKind.String)
                {
                    return result;
                }

                var b64 = contentEl.GetString();
                if (string.IsNullOrEmpty(b64)) return result;

                var raw = Convert.FromBase64String(b64);
                if (raw.Length <= 6 || raw[0] != (byte)'k' || raw[1] != (byte)'r' || raw[2] != (byte)'c' || raw[3] != (byte)'1')
                {
                    return result;
                }

                var enc = new byte[raw.Length - 4];
                for (var i = 0; i < enc.Length; i++)
                {
                    enc[i] = (byte)(raw[i + 4] ^ KrcKey[i % KrcKey.Length]);
                }

                using var encMs = new MemoryStream(enc);
                using var zStream = new ZLibStream(encMs, CompressionMode.Decompress);
                using var sr = new StreamReader(zStream, Encoding.UTF8);
                var krcText = await sr.ReadToEndAsync(cts.Token);

                var transContent = new List<string>();
                var romaContent = new List<string>();
                var langMatch = Regex.Match(krcText, @"\[language:([^\]]+)\]");
                if (langMatch.Success)
                {
                    try
                    {
                        var langBytes = Convert.FromBase64String(langMatch.Groups[1].Value);
                        var langJson = Encoding.UTF8.GetString(langBytes);
                        using var langDoc = JsonDocument.Parse(langJson);
                        if (langDoc.RootElement.TryGetProperty("content", out var contentsEl) &&
                            contentsEl.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var block in contentsEl.EnumerateArray())
                            {
                                var bType = block.TryGetProperty("type", out var tp) && tp.ValueKind == JsonValueKind.Number ? tp.GetInt32() : -1;
                                if (!block.TryGetProperty("lyricContent", out var lcEl) || lcEl.ValueKind != JsonValueKind.Array)
                                    continue;

                                if (bType == 1 && transContent.Count == 0)
                                {
                                    foreach (var row in lcEl.EnumerateArray())
                                    {
                                        if (row.ValueKind == JsonValueKind.Array)
                                        {
                                            var joined = string.Concat(row.EnumerateArray().Select(x => x.GetString() ?? "")).Trim();
                                            if (joined.Contains("享有本翻译作品的著作权") || joined.Contains("腾讯音乐")) joined = "";
                                            transContent.Add(joined);
                                        }
                                        else
                                        {
                                            transContent.Add("");
                                        }
                                    }
                                }
                                else if (bType == 0 && romaContent.Count == 0)
                                {
                                    foreach (var row in lcEl.EnumerateArray())
                                    {
                                        if (row.ValueKind == JsonValueKind.Array)
                                        {
                                            var joined = string.Join(" ", row.EnumerateArray().Select(x => (x.GetString() ?? "").Trim()).Where(s => s.Length > 0));
                                            joined = Regex.Replace(joined, @"\s+", " ").Trim();
                                            romaContent.Add(joined);
                                        }
                                        else
                                        {
                                            romaContent.Add("");
                                        }
                                    }
                                }
                            }
                        }
                    }
                    catch
                    {
                    }
                }

                var lineIdx = 0;
                foreach (var rawLine in krcText.Split(["\r\n", "\n"], StringSplitOptions.None))
                {
                    var lm = Regex.Match(rawLine, @"^\[(\d+),(\d+)\](.*)$");
                    if (!lm.Success) continue;
                    var timeMs = int.Parse(lm.Groups[1].Value);
                    var durMs = int.Parse(lm.Groups[2].Value);
                    var orig = Regex.Replace(lm.Groups[3].Value, @"<[^>]+>", "").Trim();
                    var trans = lineIdx < transContent.Count ? transContent[lineIdx].Trim() : "";
                    var phonetic = lineIdx < romaContent.Count ? romaContent[lineIdx].Trim() : "";
                    result.Add(new KrcLineDto(timeMs, durMs, orig, trans, phonetic));
                    lineIdx++;
                }
                return result;
            }

            list = await TryFetchKugouWithTitleAsync(title);
            if (list.Count == 0)
            {
                var aggTitle = CleanTitleAggressive(rawTitle);
                if (!string.IsNullOrEmpty(aggTitle) && !aggTitle.Equals(title, StringComparison.OrdinalIgnoreCase))
                {
                    list = await TryFetchKugouWithTitleAsync(aggTitle);
                }
            }
        }
        catch
        {
        }
        return list;
    }

    private static async Task<(string synced, string plain)> FetchLrclibAsync(string rawTitle, string rawArtist, double durationSec)
    {
        var plainFallback = "";
        try
        {
            var title = CleanTitleForSearch(rawTitle);
            var artist = CleanPrimaryArtist(rawArtist);
            if (string.IsNullOrEmpty(title)) return ("", "");

            static (string synced, string plain) ExtractLrclib(JsonElement el)
            {
                var s = el.TryGetProperty("syncedLyrics", out var sp) && sp.ValueKind == JsonValueKind.String ? (sp.GetString() ?? "") : "";
                var p = el.TryGetProperty("plainLyrics", out var pp) && pp.ValueKind == JsonValueKind.String ? (pp.GetString() ?? "") : "";
                return (s.Trim(), p.Trim());
            }

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));

            try
            {
                var getUrl = $"https://lrclib.net/api/get?track_name={Uri.EscapeDataString(title)}&artist_name={Uri.EscapeDataString(artist)}";
                using var getResp = await SharedHttp.GetAsync(getUrl, cts.Token);
                if (getResp.IsSuccessStatusCode)
                {
                    var getJson = await getResp.Content.ReadAsStringAsync(cts.Token);
                    using var getDoc = JsonDocument.Parse(getJson);
                    var (synced, plain) = ExtractLrclib(getDoc.RootElement);
                    if (!string.IsNullOrEmpty(synced)) return (synced, plain);
                    if (!string.IsNullOrEmpty(plain)) plainFallback = plain;
                }
            }
            catch
            {
            }

            async Task<(string synced, string plain)> SearchSyncedAsync(string qText, string matchTitle)
            {
                var url = $"https://lrclib.net/api/search?q={Uri.EscapeDataString(qText)}";
                var json = await SharedHttp.GetStringAsync(url, cts.Token);
                using var doc = JsonDocument.Parse(json);
                if (doc.RootElement.ValueKind != JsonValueKind.Array || doc.RootElement.GetArrayLength() == 0)
                    return ("", "");

                var normArtist = NormalizeToken(RemoveDiacritics(artist));
                var bestScore = int.MinValue;
                var bestSynced = "";
                var bestPlain = "";

                foreach (var item in doc.RootElement.EnumerateArray())
                {
                    var (synced, plain) = ExtractLrclib(item);
                    if (string.IsNullOrEmpty(plainFallback) && !string.IsNullOrEmpty(plain))
                    {
                        plainFallback = plain;
                    }
                    if (string.IsNullOrEmpty(synced)) continue;

                    var cTitle = item.TryGetProperty("trackName", out var tp) && tp.ValueKind == JsonValueKind.String ? (tp.GetString() ?? "") : "";
                    var cArtist = item.TryGetProperty("artistName", out var ap) && ap.ValueKind == JsonValueKind.String ? (ap.GetString() ?? "") : "";
                    var cDur = item.TryGetProperty("duration", out var dp) && dp.ValueKind == JsonValueKind.Number ? dp.GetDouble() : 0;
                    if (!TitleLooksMatch(title, cTitle) && !TitleLooksMatch(matchTitle, cTitle)) continue;

                    var score = 30;
                    var normCArtist = NormalizeToken(RemoveDiacritics(cArtist));
                    if (!string.IsNullOrEmpty(normArtist) && !string.IsNullOrEmpty(normCArtist) &&
                        (normCArtist.Contains(normArtist, StringComparison.Ordinal) || normArtist.Contains(normCArtist, StringComparison.Ordinal)))
                    {
                        score += 35;
                    }
                    if (durationSec > 0 && cDur > 0)
                    {
                        var diff = Math.Abs(cDur - durationSec);
                        if (diff <= 5) score += 30;
                        else if (diff <= 12) score += 15;
                        else if (diff > 25) score -= 25;
                    }

                    if (score > bestScore)
                    {
                        bestScore = score;
                        bestSynced = synced;
                        bestPlain = plain;
                    }
                }

                return bestScore >= 30 ? (bestSynced, bestPlain) : ("", "");
            }

            var qMain = string.IsNullOrEmpty(artist) ? title : $"{title} {artist}";
            var res = await SearchSyncedAsync(qMain, title);
            if (!string.IsNullOrEmpty(res.synced)) return res;

            var asciiArtist = RemoveDiacritics(artist);
            if (!string.IsNullOrEmpty(asciiArtist) && !asciiArtist.Equals(artist, StringComparison.Ordinal))
            {
                var res2 = await SearchSyncedAsync($"{title} {asciiArtist}", title);
                if (!string.IsNullOrEmpty(res2.synced)) return res2;
            }

            var aggTitle = CleanTitleAggressive(rawTitle);
            if (!string.IsNullOrEmpty(aggTitle) && !aggTitle.Equals(title, StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    var aggGetUrl = $"https://lrclib.net/api/get?track_name={Uri.EscapeDataString(aggTitle)}&artist_name={Uri.EscapeDataString(artist)}";
                    using var aggResp = await SharedHttp.GetAsync(aggGetUrl, cts.Token);
                    if (aggResp.IsSuccessStatusCode)
                    {
                        var aggJson = await aggResp.Content.ReadAsStringAsync(cts.Token);
                        using var aggDoc = JsonDocument.Parse(aggJson);
                        var (synced, plain) = ExtractLrclib(aggDoc.RootElement);
                        if (!string.IsNullOrEmpty(synced)) return (synced, plain);
                        if (string.IsNullOrEmpty(plainFallback) && !string.IsNullOrEmpty(plain)) plainFallback = plain;
                    }
                }
                catch
                {
                }

                var qAgg = string.IsNullOrEmpty(artist) ? aggTitle : $"{aggTitle} {artist}";
                var res3 = await SearchSyncedAsync(qAgg, aggTitle);
                if (!string.IsNullOrEmpty(res3.synced)) return res3;

                if (!string.IsNullOrEmpty(asciiArtist) && !asciiArtist.Equals(artist, StringComparison.Ordinal))
                {
                    var res4 = await SearchSyncedAsync($"{aggTitle} {asciiArtist}", aggTitle);
                    if (!string.IsNullOrEmpty(res4.synced)) return res4;
                }
            }
        }
        catch
        {
        }
        return ("", plainFallback);
    }

    private static async Task<(string lrc, string tlyric, string romalrc)> FetchNetEaseLyricsAsync(string rawTitle, string rawArtist, double durationSec)
    {
        try
        {
            var artist = CleanPrimaryArtist(rawArtist);
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));

            async Task<long> FindBestNetEaseSongIdAsync(string searchTitle)
            {
                if (string.IsNullOrWhiteSpace(searchTitle)) return 0;
                var query = string.IsNullOrEmpty(artist) ? searchTitle : $"{searchTitle} {artist}";
                using var searchReq = new HttpRequestMessage(HttpMethod.Post, "https://music.163.com/api/cloudsearch/pc");
                searchReq.Headers.Referrer = new Uri("https://music.163.com/");
                searchReq.Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["s"] = query,
                    ["type"] = "1",
                    ["limit"] = "8",
                    ["offset"] = "0"
                });

                using var searchResp = await SharedHttp.SendAsync(searchReq, cts.Token);
                if (!searchResp.IsSuccessStatusCode) return 0;
                var searchJson = await searchResp.Content.ReadAsStringAsync(cts.Token);
                using var searchDoc = JsonDocument.Parse(searchJson);
                if (!searchDoc.RootElement.TryGetProperty("result", out var resEl) ||
                    !resEl.TryGetProperty("songs", out var songsEl) ||
                    songsEl.ValueKind != JsonValueKind.Array)
                {
                    return 0;
                }

                long bestId = 0;
                var bestScore = int.MinValue;
                var normTitle = NormalizeToken(RemoveDiacritics(searchTitle));
                var normArtist = NormalizeToken(RemoveDiacritics(artist));
                var lowerQueryTitle = searchTitle.ToLowerInvariant();
                var wantsRemix = lowerQueryTitle.Contains("remix");
                var wantsLive = lowerQueryTitle.Contains("live") || lowerQueryTitle.Contains("现场");

                foreach (var song in songsEl.EnumerateArray())
                {
                    var sName = song.TryGetProperty("name", out var np) ? (np.GetString() ?? "") : "";
                    if (!TitleLooksMatch(searchTitle, sName)) continue;

                    var dtMs = song.TryGetProperty("dt", out var dtp) && dtp.ValueKind == JsonValueKind.Number ? dtp.GetDouble() : 0;
                    var durDiff = (durationSec > 0 && dtMs > 0) ? Math.Abs(dtMs / 1000.0 - durationSec) : 0;
                    if (durationSec > 0 && dtMs > 0 && durDiff > 12.0) continue;

                    var artistMatch = string.IsNullOrEmpty(normArtist);
                    if (!artistMatch && song.TryGetProperty("ar", out var arEl) && arEl.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var a in arEl.EnumerateArray())
                        {
                            var an = NormalizeToken(RemoveDiacritics(a.TryGetProperty("name", out var anp) ? (anp.GetString() ?? "") : ""));
                            if (!string.IsNullOrEmpty(an) && (an.Contains(normArtist, StringComparison.Ordinal) || normArtist.Contains(an, StringComparison.Ordinal)))
                            {
                                artistMatch = true;
                                break;
                            }
                        }
                    }
                    if (!artistMatch) continue;

                    if (!song.TryGetProperty("id", out var sidp) || !sidp.TryGetInt64(out var sid) || sid <= 0) continue;

                    var score = 40;
                    var normCand = NormalizeToken(RemoveDiacritics(sName));
                    if (!string.IsNullOrEmpty(normTitle) && normCand == normTitle) score += 25;
                    if (durationSec > 0 && dtMs > 0)
                    {
                        if (durDiff <= 3.0) score += 30;
                        else if (durDiff <= 6.0) score += 18;
                        else score += 6;
                    }
                    var lowerCand = sName.ToLowerInvariant();
                    if (!wantsRemix && lowerCand.Contains("remix")) score -= 35;
                    if (!wantsLive && (lowerCand.Contains("live") || lowerCand.Contains("现场"))) score -= 35;
                    if (lowerCand.Contains("伴奏") || lowerCand.Contains("instrumental")) score -= 60;

                    if (score > bestScore)
                    {
                        bestScore = score;
                        bestId = sid;
                    }
                }
                return bestId;
            }

            var title = CleanTitleForSearch(rawTitle);
            var matchedId = await FindBestNetEaseSongIdAsync(title);
            if (matchedId <= 0)
            {
                var aggTitle = CleanTitleAggressive(rawTitle);
                if (!string.IsNullOrEmpty(aggTitle) && !aggTitle.Equals(title, StringComparison.OrdinalIgnoreCase))
                {
                    matchedId = await FindBestNetEaseSongIdAsync(aggTitle);
                }
            }

            if (matchedId <= 0) return ("", "", "");

            using var lyrReq = new HttpRequestMessage(HttpMethod.Get, $"https://music.163.com/api/song/lyric?os=pc&id={matchedId}&lv=-1&tv=-1&rv=-1");
            lyrReq.Headers.Referrer = new Uri("https://music.163.com/");
            using var lyrResp = await SharedHttp.SendAsync(lyrReq, cts.Token);
            if (!lyrResp.IsSuccessStatusCode) return ("", "", "");
            var lyrJson = await lyrResp.Content.ReadAsStringAsync(cts.Token);
            using var lyrDoc = JsonDocument.Parse(lyrJson);

            var lrc = "";
            var tlyric = "";
            var romalrc = "";
            if (lyrDoc.RootElement.TryGetProperty("lrc", out var lEl) && lEl.TryGetProperty("lyric", out var lp))
                lrc = lp.GetString() ?? "";
            if (lyrDoc.RootElement.TryGetProperty("tlyric", out var tlEl) && tlEl.TryGetProperty("lyric", out var tlp))
                tlyric = tlp.GetString() ?? "";
            if (lyrDoc.RootElement.TryGetProperty("romalrc", out var rlEl) && rlEl.TryGetProperty("lyric", out var rlp))
                romalrc = rlp.GetString() ?? "";
            return (lrc, tlyric, romalrc);
        }
        catch
        {
            return ("", "", "");
        }
    }

    [STAThread]
    private static void Main(string[] args)
    {
        var showRequested = args.Any(a => a.Equals("--show", StringComparison.OrdinalIgnoreCase));
        var watchNcm = args.Any(a => a.Equals("--watch-ncm", StringComparison.OrdinalIgnoreCase));

        using var mutex = new Mutex(true, MutexName, out var createdNew);
        if (!createdNew)
        {
            if (showRequested)
            {
                try
                {
                    using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
                    client.PostAsync($"{BaseUrl}/show", null).GetAwaiter().GetResult();
                }
                catch
                {
                }
            }
            return;
        }

        ApplicationConfiguration.Initialize();

        var form = new BridgeForm(startVisible: showRequested, watchNcm: watchNcm);

        var builder = WebApplication.CreateBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls(BaseUrl);
        builder.Services.AddCors(options =>
        {
            options.AddDefaultPolicy(policy =>
                policy.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader());
        });

        var app = builder.Build();
        app.UseCors();
        app.UseWebSockets();

        app.MapGet("/health", () => Results.Json(new
        {
            ok = true,
            version = BridgeVersion,
            ready = form.Ready,
            authorized = form.Authorized,
            storefront = form.Storefront,
            visible = form.Visible,
            currentTrack = form.CurrentTrack
        }));

        app.MapGet("/debug", async () => Results.Content(await form.GetDebugJsonAsync(), "application/json; charset=utf-8"));

        app.MapGet("/cover.png", async (HttpContext ctx, string? url) =>
        {
            if (string.IsNullOrWhiteSpace(url) ||
                !Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
                (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
            {
                return Results.BadRequest();
            }

            var host = uri.Host.ToLowerInvariant();
            if (!(host.EndsWith(".mzstatic.com") || host.EndsWith(".apple.com") ||
                  host.EndsWith(".126.net") || host.EndsWith(".163.com")))
            {
                return Results.BadRequest();
            }

            if (CoverCache.TryGetValue(url, out var cachedPng))
            {
                ctx.Response.Headers.CacheControl = "public, max-age=86400";
                return Results.Bytes(cachedPng, "image/png");
            }

            try
            {
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(8));
                using var resp = await SharedHttp.GetAsync(uri, cts.Token);
                if (!resp.IsSuccessStatusCode)
                {
                    return Results.StatusCode((int)resp.StatusCode);
                }

                var rawBytes = await resp.Content.ReadAsByteArrayAsync(cts.Token);
                var contentType = resp.Content.Headers.ContentType?.MediaType ?? "image/jpeg";

                try
                {
                    using var msIn = new MemoryStream(rawBytes);
                    using var srcImg = new Bitmap(msIn);
                    using var dstImg = new Bitmap(330, 330, PixelFormat.Format32bppArgb);
                    using (var g = Graphics.FromImage(dstImg))
                    {
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.SmoothingMode = SmoothingMode.HighQuality;
                        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        g.DrawImage(srcImg, 0, 0, 330, 330);
                    }
                    using var msOut = new MemoryStream();
                    dstImg.Save(msOut, ImageFormat.Png);
                    var pngBytes = msOut.ToArray();

                    if (CoverCache.Count > 80) CoverCache.Clear();
                    CoverCache[url] = pngBytes;

                    ctx.Response.Headers.CacheControl = "public, max-age=86400";
                    return Results.Bytes(pngBytes, "image/png");
                }
                catch
                {
                    ctx.Response.Headers.CacheControl = "public, max-age=86400";
                    return Results.Bytes(rawBytes, contentType);
                }
            }
            catch
            {
                return Results.StatusCode(StatusCodes.Status502BadGateway);
            }
        });

        app.MapGet("/lyrics-enrich", async (string? title, string? artist, double? duration) =>
        {
            var rawTitle = (title ?? "").Trim();
            var rawArtist = (artist ?? "").Trim();
            var durSec = duration.GetValueOrDefault(0);
            if (string.IsNullOrEmpty(rawTitle))
            {
                return Results.Json(new { ok = false, hasData = false, krcLines = Array.Empty<object>(), ncmLrc = "", ncmTlyric = "", ncmRomalrc = "", lrclibSynced = "", lrclibPlain = "" });
            }

            var cacheKey = $"{rawTitle}|{rawArtist}|{Math.Round(durSec)}";
            if (LyricEnrichCache.TryGetValue(cacheKey, out var cachedJson))
            {
                return Results.Content(cachedJson, "application/json; charset=utf-8");
            }

            var krcTask = FetchKugouKrcAsync(rawTitle, rawArtist, durSec);
            var ncmTask = FetchNetEaseLyricsAsync(rawTitle, rawArtist, durSec);
            var lrclibTask = FetchLrclibAsync(rawTitle, rawArtist, durSec);
            await Task.WhenAll(krcTask, ncmTask, lrclibTask);

            var krcLines = await krcTask;
            var (ncmLrc, ncmTlyric, ncmRomalrc) = await ncmTask;
            var (lrclibSynced, lrclibPlain) = await lrclibTask;

            var hasData = krcLines.Count > 0 ||
                          !string.IsNullOrWhiteSpace(ncmLrc) ||
                          !string.IsNullOrWhiteSpace(ncmTlyric) ||
                          !string.IsNullOrWhiteSpace(ncmRomalrc) ||
                          !string.IsNullOrWhiteSpace(lrclibSynced) ||
                          !string.IsNullOrWhiteSpace(lrclibPlain);

            var json = JsonSerializer.Serialize(new
            {
                ok = true,
                hasData,
                krcLines,
                ncmLrc,
                ncmTlyric,
                ncmRomalrc,
                lrclibSynced,
                lrclibPlain
            });

            if (hasData)
            {
                if (LyricEnrichCache.Count > 200) LyricEnrichCache.Clear();
                LyricEnrichCache[cacheKey] = json;
            }
            return Results.Content(json, "application/json; charset=utf-8");
        });

        app.MapMethods("/show", new[] { "GET", "POST" }, () =>
        {
            form.ShowBridgeWindow();
            return Results.Json(new { ok = true, visible = true });
        });

        app.MapMethods("/hide", new[] { "GET", "POST" }, () =>
        {
            form.HideToBackground();
            return Results.Json(new { ok = true, visible = false });
        });

        app.MapPost("/exit", () =>
        {
            _ = Task.Run(async () =>
            {
                await Task.Delay(100);
                form.RequestExit();
            });
            return Results.Json(new { ok = true });
        });

        app.Map("/ws", async (HttpContext ctx) =>
        {
            if (!ctx.WebSockets.IsWebSocketRequest)
            {
                ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
                return;
            }
            using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
            await form.HandleWebSocketAsync(ws, ctx.RequestAborted);
        });

        _ = Task.Run(async () =>
        {
            try
            {
                await app.RunAsync();
            }
            catch
            {
            }
        });

        Application.Run(form);

        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(1));
            app.StopAsync(cts.Token).GetAwaiter().GetResult();
        }
        catch
        {
        }
    }
}
