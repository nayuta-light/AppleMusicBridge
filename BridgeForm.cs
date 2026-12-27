using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AppleMusicBridge;

public sealed class BridgeForm : Form
{
    private sealed class WsClient(WebSocket socket)
    {
        public WebSocket Socket { get; } = socket;
        public Channel<byte[]> Outbox { get; } = Channel.CreateUnbounded<byte[]>(new UnboundedChannelOptions
        {
            SingleReader = true,
            SingleWriter = false
        });
    }

    private readonly WebView2 _webView;
    private readonly Label _statusLabel;
    private readonly System.Windows.Forms.Timer _watchdogTimer;
    private readonly ConcurrentDictionary<Guid, WsClient> _wsClients = new();
    private readonly bool _startVisible;
    private readonly bool _watchNcm;
    private bool _hasSeenNcm;
    private bool _stoppedForMissingNcm;
    private int _missingNcmCount;
    private int _wsDisconnectSeq;
    private bool _exiting;
    private string _userDataFolder = "";
    private string _savedStorefront = "us";
    private bool _hasSavedStorefront;
    private DateTime _lastAutoRecoverUtc = DateTime.MinValue;

    private string GetHomeUrl() =>
        $"https://music.apple.com/{(IsValidStorefront(_savedStorefront) ? _savedStorefront : "us")}/home";

    private static bool IsAppleAuthHost(string host)
    {
        return host.Equals("idmsa.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.EndsWith(".idmsa.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.Equals("appleid.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.EndsWith(".appleid.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.Equals("auth.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.EndsWith(".auth.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.Equals("signin.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.Equals("gsa.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.Equals("iforgot.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.Equals("account.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.EndsWith(".account.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.Equals("appleid.cdn-apple.com", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsMusicHost(string host)
    {
        return host.Equals("music.apple.com", StringComparison.OrdinalIgnoreCase) ||
               host.EndsWith(".music.apple.com", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsAllowedNavigationUri(Uri uri)
    {
        return uri.Scheme.Equals("about", StringComparison.OrdinalIgnoreCase) ||
               IsMusicHost(uri.Host) ||
               IsAppleAuthHost(uri.Host);
    }

    public bool Ready { get; private set; }
    public bool Authorized { get; private set; }
    public string Storefront { get; private set; } = "us";
    public string? CurrentTrack { get; private set; }

    public BridgeForm(bool startVisible, bool watchNcm)
    {
        _startVisible = startVisible;
        _watchNcm = watchNcm;

        Text = "Apple Music 桥接播放器";
        Size = new Size(1100, 760);
        MinimumSize = new Size(760, 520);

        if (!_startVisible)
        {
            Opacity = 0;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-20000, -20000);
        }
        else
        {
            StartPosition = FormStartPosition.CenterScreen;
        }

        var toolbar = new Panel
        {
            Dock = DockStyle.Top,
            Height = 36,
            BackColor = Color.FromArgb(245, 245, 247),
            Padding = new Padding(10, 4, 10, 4)
        };

        _statusLabel = new Label
        {
            AutoSize = false,
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleLeft,
            Font = new Font("Microsoft YaHei UI", 9f),
            Text = "状态: 正在初始化 Apple Music..."
        };

        var btnHide = new Button
        {
            Text = "隐藏到后台",
            Dock = DockStyle.Right,
            Width = 96,
            FlatStyle = FlatStyle.System
        };
        btnHide.Click += (_, _) => HideToBackground();

        var btnReload = new Button
        {
            Text = "刷新页面",
            Dock = DockStyle.Right,
            Width = 84,
            FlatStyle = FlatStyle.System
        };
        btnReload.Click += (_, _) =>
        {
            var core = _webView?.CoreWebView2;
            if (core == null) return;
            if (!Uri.TryCreate(core.Source, UriKind.Absolute, out var srcUri) || !IsMusicHost(srcUri.Host))
            {
                core.Navigate(GetHomeUrl());
            }
            else
            {
                core.Reload();
            }
        };

        var btnExit = new Button
        {
            Text = "退出服务",
            Dock = DockStyle.Right,
            Width = 84,
            FlatStyle = FlatStyle.System
        };
        btnExit.Click += (_, _) => RequestExit();

        toolbar.Controls.Add(_statusLabel);
        toolbar.Controls.Add(btnReload);
        toolbar.Controls.Add(btnHide);
        toolbar.Controls.Add(btnExit);

        _webView = new WebView2
        {
            Dock = DockStyle.Fill
        };

        Controls.Add(_webView);
        Controls.Add(toolbar);

        Shown += OnFormShown;
        FormClosing += OnFormClosing;

        _hasSeenNcm = _watchNcm || IsCloudMusicRunning();
        _watchdogTimer = new System.Windows.Forms.Timer { Interval = 1000 };
        _watchdogTimer.Tick += (_, _) => CheckCloudMusicProcess();
        _watchdogTimer.Start();
    }

    private static string ResolveUserDataFolder()
    {
        var localFolder = Path.Combine(AppContext.BaseDirectory, "webview-data");
        if (Directory.Exists(localFolder))
        {
            return localFolder;
        }
        if (AppContext.BaseDirectory.Contains("plugins_runtime", StringComparison.OrdinalIgnoreCase))
        {
            var appDataFolder = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "AppleMusicBridge",
                "webview-data"
            );
            if (HasExistingSessionData(appDataFolder))
            {
                return appDataFolder;
            }

            // Fallback to standalone BetterNCM directory (e.g. C:\betterncm\AppleMusicBridge\webview-data)
            try
            {
                var dir = new DirectoryInfo(AppContext.BaseDirectory);
                while (dir != null)
                {
                    if (dir.Name.Equals("plugins_runtime", StringComparison.OrdinalIgnoreCase) && dir.Parent != null)
                    {
                        var siblingLegacy = Path.Combine(dir.Parent.FullName, "AppleMusicBridge", "webview-data");
                        if (HasExistingSessionData(siblingLegacy))
                        {
                            return siblingLegacy;
                        }
                        break;
                    }
                    dir = dir.Parent;
                }
            }
            catch
            {
            }

            const string defaultLegacy = @"C:\betterncm\AppleMusicBridge\webview-data";
            if (HasExistingSessionData(defaultLegacy))
            {
                return defaultLegacy;
            }

            return appDataFolder;
        }
        return localFolder;
    }

    private static bool HasExistingSessionData(string folder)
    {
        if (string.IsNullOrWhiteSpace(folder) || !Directory.Exists(folder)) return false;
        return File.Exists(Path.Combine(folder, "storefront.txt")) ||
               Directory.Exists(Path.Combine(folder, "EBWebView"));
    }

    private static bool IsValidStorefront(string? sf) =>
        sf is { Length: 2 } && char.IsAsciiLetter(sf[0]) && char.IsAsciiLetter(sf[1]);

    private static bool TryLoadSavedStorefront(string userDataFolder, out string storefront)
    {
        try
        {
            var path = Path.Combine(userDataFolder, "storefront.txt");
            if (File.Exists(path))
            {
                var saved = File.ReadAllText(path).Trim().ToLowerInvariant();
                if (IsValidStorefront(saved))
                {
                    storefront = saved;
                    return true;
                }
            }
        }
        catch
        {
        }
        storefront = "us";
        return false;
    }

    private static void SaveStorefront(string userDataFolder, string sf)
    {
        if (string.IsNullOrEmpty(userDataFolder) || !IsValidStorefront(sf)) return;
        try
        {
            Directory.CreateDirectory(userDataFolder);
            var path = Path.Combine(userDataFolder, "storefront.txt");
            File.WriteAllText(path, sf.ToLowerInvariant());
        }
        catch
        {
        }
    }

    private async void OnFormShown(object? sender, EventArgs e)
    {
        Shown -= OnFormShown;
        try
        {
            _userDataFolder = ResolveUserDataFolder();
            Directory.CreateDirectory(_userDataFolder);
            _hasSavedStorefront = TryLoadSavedStorefront(_userDataFolder, out _savedStorefront);
            Storefront = _savedStorefront;
            var options = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-features=CalculateNativeWinOcclusion --disable-quic");
            var env = await CoreWebView2Environment.CreateAsync(null, _userDataFolder, options);

            await _webView.EnsureCoreWebView2Async(env);
            var core = _webView.CoreWebView2;
            try
            {
                // One-time HTTP disk cache clear after migrating host origin from beta.music.apple.com to music.apple.com
                // so stale cached amp-api responses with Access-Control-Allow-Origin: https://beta.music.apple.com do not cause CORS blocks.
                // Strictly clears DiskCache only; cookies, LocalStorage, and login sessions remain intact.
                var cacheMigratedFlag = Path.Combine(_userDataFolder, "cache-origin-music-v1.flag");
                if (!File.Exists(cacheMigratedFlag))
                {
                    await core.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache);
                    File.WriteAllText(cacheMigratedFlag, DateTime.UtcNow.ToString("O"));
                }
            }
            catch
            {
            }
            core.Settings.AreDefaultContextMenusEnabled = true;
            core.PermissionRequested += (_, ev) =>
            {
                if (Uri.TryCreate(ev.Uri, UriKind.Absolute, out var u) &&
                    u.Host.EndsWith("music.apple.com", StringComparison.OrdinalIgnoreCase))
                {
                    ev.State = CoreWebView2PermissionState.Allow;
                }
            };
            core.NavigationStarting += (_, ev) =>
            {
                if (!Uri.TryCreate(ev.Uri, UriKind.Absolute, out var uri)) return;
                if (!uri.Scheme.Equals(Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) &&
                    !uri.Scheme.Equals(Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }
                if (!IsAllowedNavigationUri(uri))
                {
                    ev.Cancel = true;
                    UpdateStatusLabel($"已拦截外部页面跳转: {uri.Host}");
                    return;
                }
                // Allow music.apple.com/cn/... to load as the MusicKit host shell on China direct IP;
                // BridgeScript.cs rewrites /v1/catalog/cn/ API requests to the user's real account storefront.
            };
            core.NewWindowRequested += (_, ev) =>
            {
                if (Uri.TryCreate(ev.Uri, UriKind.Absolute, out var uri) && !IsAllowedNavigationUri(uri))
                {
                    ev.Handled = true;
                }
            };
            core.NavigationCompleted += (_, _) =>
            {
                if (!Uri.TryCreate(core.Source, UriKind.Absolute, out var srcUri)) return;
                if (!IsMusicHost(srcUri.Host) && !IsAppleAuthHost(srcUri.Host))
                {
                    Ready = false;
                    BroadcastWs(JsonSerializer.Serialize(new
                    {
                        @event = "status",
                        ready = false,
                        authorized = Authorized,
                        storefront = Storefront
                    }));
                    if ((DateTime.UtcNow - _lastAutoRecoverUtc).TotalSeconds > 5)
                    {
                        _lastAutoRecoverUtc = DateTime.UtcNow;
                        core.Navigate(GetHomeUrl());
                    }
                }
            };
            core.WebMessageReceived += OnCoreWebMessageReceived;

            if (_hasSavedStorefront && IsValidStorefront(_savedStorefront) &&
                !_savedStorefront.Equals("cn", StringComparison.OrdinalIgnoreCase))
            {
                await core.AddScriptToExecuteOnDocumentCreatedAsync(
                    $"window.__amBridgeSavedStorefront = '{_savedStorefront.ToLowerInvariant()}';");
            }
            await core.AddScriptToExecuteOnDocumentCreatedAsync(BridgeScript.Js);
            core.Navigate(GetHomeUrl());
        }
        catch (Exception ex)
        {
            UpdateStatusLabel($"WebView2 初始化失败: {ex.Message}");
        }
        finally
        {
            if (!_startVisible && !_exiting)
            {
                Hide();
            }
        }
    }

    private void OnFormClosing(object? sender, FormClosingEventArgs e)
    {
        if (!_exiting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            HideToBackground();
        }
    }

    private static bool IsCloudMusicRunning()
    {
        try
        {
            var procs = Process.GetProcessesByName("cloudmusic");
            var any = procs.Length > 0;
            foreach (var p in procs)
            {
                try { p.Dispose(); } catch { }
            }
            return any;
        }
        catch
        {
            return false;
        }
    }

    private void CheckCloudMusicProcess()
    {
        if (_exiting) return;
        try
        {
            var running = IsCloudMusicRunning();
            if (!running)
            {
                if (_hasSeenNcm && !_stoppedForMissingNcm)
                {
                    _stoppedForMissingNcm = true;
                    SendToWebView("{\"action\":\"stop\"}");
                }
                if (_hasSeenNcm && !Visible)
                {
                    _missingNcmCount++;
                    if (_missingNcmCount >= 2)
                    {
                        RequestExit();
                    }
                }
            }
            else
            {
                _hasSeenNcm = true;
                _stoppedForMissingNcm = false;
                _missingNcmCount = 0;
            }
        }
        catch
        {
        }
    }

    public void ShowBridgeWindow()
    {
        if (IsDisposed) return;
        if (InvokeRequired)
        {
            BeginInvoke(ShowBridgeWindow);
            return;
        }

        Opacity = 1;
        ShowInTaskbar = true;
        if (WindowState == FormWindowState.Minimized)
        {
            WindowState = FormWindowState.Normal;
        }
        var area = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 800);
        if (Location.X < -5000 || Location.Y < -5000)
        {
            Location = new Point(
                area.Left + Math.Max(0, (area.Width - Width) / 2),
                area.Top + Math.Max(0, (area.Height - Height) / 2)
            );
        }
        Show();
        BringToFront();
        Activate();
    }

    public void HideToBackground()
    {
        if (IsDisposed) return;
        if (InvokeRequired)
        {
            BeginInvoke(HideToBackground);
            return;
        }
        ShowInTaskbar = false;
        Hide();
    }

    public void RequestExit()
    {
        if (IsDisposed) return;
        if (InvokeRequired)
        {
            BeginInvoke(RequestExit);
            return;
        }
        if (_exiting) return;
        _exiting = true;
        _watchdogTimer.Stop();
        try { SendToWebView("{\"action\":\"stop\"}"); } catch { }
        foreach (var kv in _wsClients)
        {
            if (_wsClients.TryRemove(kv.Key, out var client))
            {
                client.Outbox.Writer.TryComplete();
                try { client.Socket.Abort(); } catch { }
            }
        }
        try { _webView.Dispose(); } catch { }
        Close();
        Application.ExitThread();
    }

    public Task<string> GetDebugJsonAsync()
    {
        var tcs = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        if (IsDisposed)
        {
            tcs.SetResult("{\"error\":\"disposed\"}");
            return tcs.Task;
        }

        void Run()
        {
            _ = FetchDebugAsync();
        }

        async Task FetchDebugAsync()
        {
            try
            {
                if (_webView.CoreWebView2 == null)
                {
                    tcs.TrySetResult("{\"error\":\"webview_not_ready\"}");
                    return;
                }
                var raw = await _webView.CoreWebView2.ExecuteScriptAsync("JSON.stringify(window.__amBridgeLiveDebug ? window.__amBridgeLiveDebug() : (window.__amBridgeLastDebug || { error: 'not_injected', href: location.href }))");
                var unescaped = JsonSerializer.Deserialize<string>(raw) ?? "{}";
                tcs.TrySetResult(unescaped);
            }
            catch (Exception ex)
            {
                tcs.TrySetResult(JsonSerializer.Serialize(new { error = ex.Message }));
            }
        }

        if (InvokeRequired)
        {
            BeginInvoke(Run);
        }
        else
        {
            Run();
        }

        return tcs.Task;
    }

    public void SendToWebView(string jsonMessage)
    {
        if (IsDisposed) return;
        if (InvokeRequired)
        {
            BeginInvoke(() => SendToWebView(jsonMessage));
            return;
        }

        if (_webView.CoreWebView2 == null) return;
        try
        {
            _webView.CoreWebView2.PostWebMessageAsJson(jsonMessage);
        }
        catch
        {
        }
    }

    public async Task HandleWebSocketAsync(WebSocket ws, CancellationToken ct)
    {
        var id = Guid.NewGuid();
        var client = new WsClient(ws);
        _wsClients[id] = client;
        _hasSeenNcm = true;
        Interlocked.Increment(ref _wsDisconnectSeq);

        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var writerTask = PumpWsOutboxAsync(id, client, linkedCts.Token);

        try
        {
            var initialStatus = JsonSerializer.Serialize(new
            {
                @event = "status",
                ready = Ready,
                authorized = Authorized,
                storefront = Storefront
            });
            client.Outbox.Writer.TryWrite(Encoding.UTF8.GetBytes(initialStatus));

            var buffer = new byte[16 * 1024];
            using var ms = new MemoryStream();
            while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), ct);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    client.Outbox.Writer.TryComplete();
                    await writerTask;
                    await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "Closing", CancellationToken.None);
                    break;
                }
                ms.Write(buffer, 0, result.Count);
                if (result.EndOfMessage)
                {
                    var text = Encoding.UTF8.GetString(ms.ToArray());
                    ms.SetLength(0);
                    if (!string.IsNullOrWhiteSpace(text))
                    {
                        SendToWebView(text);
                    }
                }
            }
        }
        catch
        {
        }
        finally
        {
            _wsClients.TryRemove(id, out _);
            client.Outbox.Writer.TryComplete();
            linkedCts.Cancel();
            try { await writerTask; } catch { }

            if (_wsClients.IsEmpty && !_exiting)
            {
                var seq = Interlocked.Increment(ref _wsDisconnectSeq);
                _ = Task.Run(async () =>
                {
                    try
                    {
                        await Task.Delay(1500);
                        if (_exiting || !_wsClients.IsEmpty || Volatile.Read(ref _wsDisconnectSeq) != seq)
                        {
                            return;
                        }
                        SendToWebView("{\"action\":\"pause\"}");
                        if (_hasSeenNcm && !IsCloudMusicRunning() && !Visible)
                        {
                            RequestExit();
                        }
                    }
                    catch
                    {
                    }
                });
            }
        }
    }

    private void OnCoreWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        var json = e.WebMessageAsJson;
        if (string.IsNullOrWhiteSpace(json)) return;

        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.TryGetProperty("event", out var evProp))
            {
                var evName = evProp.GetString();
                if (evName == "status")
                {
                    Ready = root.TryGetProperty("ready", out var r) && r.GetBoolean();
                    Authorized = root.TryGetProperty("authorized", out var a) && a.GetBoolean();
                    if (root.TryGetProperty("storefront", out var sf) && sf.GetString() is string sfStr)
                    {
                        Storefront = sfStr;
                    }
                    var sfVerified = root.TryGetProperty("storefrontVerified", out var sv) && sv.ValueKind == JsonValueKind.True;
                    if (Authorized && sfVerified && IsValidStorefront(Storefront))
                    {
                        _hasSavedStorefront = true;
                        _savedStorefront = Storefront.ToLowerInvariant();
                        SaveStorefront(_userDataFolder, _savedStorefront);
                    }
                    UpdateStatusLabel($"状态: {(Ready ? "MusicKit 就绪" : "加载中")} | {(Authorized ? "已登录 Apple Music" : "未登录 Apple Music")} | 地区: {Storefront}");
                }
                else if (evName == "loaded" || evName == "directLoaded" || evName == "mediaChanged")
                {
                    var name = root.TryGetProperty("trackName", out var tn) ? tn.GetString() : null;
                    var artist = root.TryGetProperty("artistName", out var an) ? an.GetString() : null;
                    if (!string.IsNullOrEmpty(name))
                    {
                        CurrentTrack = string.IsNullOrEmpty(artist) ? name : $"{name} - {artist}";
                        UpdateStatusLabel($"正在播放: {CurrentTrack} | 地区: {Storefront}");
                    }
                }
                else if (evName == "ended" || evName == "stopped")
                {
                    CurrentTrack = null;
                    UpdateStatusLabel($"状态: {(Ready ? "MusicKit 就绪" : "加载中")} | {(Authorized ? "已登录 Apple Music" : "未登录 Apple Music")} | 地区: {Storefront}");
                }
            }
        }
        catch
        {
        }

        BroadcastWs(json);
    }

    private void UpdateStatusLabel(string text)
    {
        if (IsDisposed) return;
        if (InvokeRequired)
        {
            BeginInvoke(() => UpdateStatusLabel(text));
            return;
        }
        _statusLabel.Text = text;
    }

    private void BroadcastWs(string json)
    {
        var bytes = Encoding.UTF8.GetBytes(json);
        foreach (var kv in _wsClients)
        {
            var client = kv.Value;
            if (client.Socket.State == WebSocketState.Open)
            {
                client.Outbox.Writer.TryWrite(bytes);
            }
            else
            {
                _wsClients.TryRemove(kv.Key, out _);
                client.Outbox.Writer.TryComplete();
            }
        }
    }

    private async Task PumpWsOutboxAsync(Guid id, WsClient client, CancellationToken ct)
    {
        try
        {
            await foreach (var bytes in client.Outbox.Reader.ReadAllAsync(ct))
            {
                if (client.Socket.State != WebSocketState.Open) break;
                await client.Socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, ct);
            }
        }
        catch
        {
            _wsClients.TryRemove(id, out _);
            try { client.Socket.Abort(); } catch { }
        }
    }
}
