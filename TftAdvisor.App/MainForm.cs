using System.Drawing;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;
using TftAdvisor.Core;

namespace TftAdvisor.App;

public sealed class MainForm : Form
{
    private readonly Label _readyPill = new();
    private readonly Label _kbLine = new();
    private readonly Label _statusLine = new();
    private readonly Button _btnAnalyze = new();
    private readonly Button _btnScout = new();
    private readonly Button _btnSync = new();
    private readonly Button _btnNew = new();
    private readonly Button _btnHide = new();
    private readonly Button _btnCancel = new();
    private readonly RichTextBox _output = new();
    private readonly Panel _progressPanel = new();
    private readonly Label _progressLabel = new();
    private readonly Label _modelLine = new();

    private Kb _kb;
    private SessionState _session = SessionStore.NewSession();
    private GameState _lastState;
    private Advice _lastAdvice;
    private string _lastShotHash;
    private long? _lastAnalysisAt;
    private bool _busy;
    private bool _matchStarted;
    private bool _matchFinalized = true;
    private int? _matchNumber;
    private CancellationTokenSource _cts;

    private const int HotkeySync = 1, HotkeyAnalyze = 2, HotkeyScout = 3, HotkeyNew = 4, HotkeyToggle = 5;
    private const int WM_HOTKEY = 0x0312;
    private const uint MOD_NOREPEAT = 0x4000;

    private static readonly Color Bg = Color.FromArgb(14, 17, 22);
    private static readonly Color PanelBg = Color.FromArgb(23, 28, 36);
    private static readonly Color Fg = Color.FromArgb(232, 237, 244);
    private static readonly Color Muted = Color.FromArgb(150, 162, 178);
    private static readonly Color Accent = Color.FromArgb(86, 170, 255);
    private static readonly Color Warn = Color.FromArgb(255, 190, 100);
    private static readonly Color Ok = Color.FromArgb(120, 220, 150);
    private static readonly Color Err = Color.FromArgb(255, 130, 120);

    public MainForm()
    {
        Text = "TFT Quân Sư";
        Width = 360;
        Height = 600;
        MinimumSize = new Size(320, 360);
        FormBorderStyle = FormBorderStyle.None;
        BackColor = Bg;
        ForeColor = Fg;
        StartPosition = FormStartPosition.Manual;
        var wa = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1920, 1080);
        Location = new Point(wa.Right - Width - 14, wa.Top + 20);
        TopMost = true;
        ShowInTaskbar = true;
        Font = new Font("Segoe UI", 9f);
        KeyPreview = false;
        BuildUi();
        Shown += async (_, _) =>
        {
            await ApplyPreparedMatchIfAnyAsync();
            ReloadKb();
            Log.Step("app", "MainForm shown", new { root = Config.Root, kbDir = Config.KbDir, log = Config.LogFile });
        };
        FormClosing += (_, _) =>
        {
            if (_matchStarted) History.FinalizeMatch(_session.Id, "thoát app", _lastState);
            UnregisterHotkeys();
        };
    }

    private void BuildUi()
    {
        var top = new Panel { Dock = DockStyle.Top, Height = 34, BackColor = PanelBg };
        var brand = new Label { Text = "♟ TFT Quân Sư", ForeColor = Fg, AutoSize = true, Location = new Point(10, 8), Font = new Font("Segoe UI", 10.5f, FontStyle.Bold) };
        _readyPill.Text = "CHƯA NẠP";
        _readyPill.AutoSize = true;
        _readyPill.ForeColor = Warn;
        _readyPill.Location = new Point(250, 10);
        _btnHide.Text = "–";
        _btnHide.SetBounds(326, 5, 28, 24);
        StyleSmallButton(_btnHide);
        _btnHide.Click += (_, _) => Hide();
        top.Controls.AddRange(new Control[] { brand, _readyPill, _btnHide });

        _kbLine.Dock = DockStyle.Top;
        _kbLine.Height = 30;
        _kbLine.ForeColor = Muted;
        _kbLine.Padding = new Padding(10, 6, 10, 0);
        _kbLine.Text = "Chưa có kho tri thức";

        var modePanel = new Panel { Dock = DockStyle.Top, Height = 92, BackColor = Bg };
        _btnAnalyze.Text = "🎯 Phân tích  (F8)";
        _btnScout.Text = "👁 Soi lobby  (F9)";
        _btnAnalyze.SetBounds(10, 6, 165, 40);
        _btnScout.SetBounds(183, 6, 165, 40);
        StyleMainButton(_btnAnalyze, Accent);
        StyleMainButton(_btnScout, Color.FromArgb(50, 82, 112));
        _btnAnalyze.Click += async (_, _) => await AnalyzeAsync("analyze");
        _btnScout.Click += async (_, _) => await AnalyzeAsync("scout");
        _statusLine.SetBounds(10, 50, 338, 18);
        _statusLine.ForeColor = Muted;
        _statusLine.AutoEllipsis = true;
        _statusLine.Text = "Chụp ảnh khi anh cần gợi ý — bấm Phân tích (F8) hoặc Soi lobby (F9)";
        _progressPanel.SetBounds(0, 70, 360, 22);
        _progressPanel.BackColor = PanelBg;
        _progressPanel.Visible = false;
        _progressLabel.SetBounds(10, 3, 280, 18);
        _progressLabel.ForeColor = Accent;
        _progressLabel.AutoEllipsis = true;
        _btnCancel.Text = "Dừng";
        _btnCancel.SetBounds(300, 1, 52, 20);
        StyleSmallButton(_btnCancel);
        _btnCancel.Click += (_, _) => CancelCurrent();
        _progressPanel.Controls.AddRange(new Control[] { _progressLabel, _btnCancel });
        modePanel.Controls.AddRange(new Control[] { _btnAnalyze, _btnScout, _statusLine, _progressPanel });

        var manual = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 34, BackColor = Bg, Padding = new Padding(8, 2, 8, 2), WrapContents = false };
        _btnSync.Text = "🔄 Nạp tri thức (F5)";
        _btnNew.Text = "🆕 Trận mới (F6)";
        _btnSync.Size = new Size(165, 28);
        _btnNew.Size = new Size(160, 28);
        StyleSmallButton(_btnSync);
        StyleSmallButton(_btnNew);
        _btnSync.Click += async (_, _) => await SyncAsync();
        _btnNew.Click += async (_, _) => await NewGameAsync();
        manual.Controls.Add(_btnSync);
        manual.Controls.Add(_btnNew);

        _modelLine.Dock = DockStyle.Bottom;
        _modelLine.Height = 22;
        _modelLine.ForeColor = Muted;
        _modelLine.Text = "📤 Gửi ảnh tới: kiểm tra… · F7 ẩn/hiện";
        _modelLine.Padding = new Padding(10, 3, 10, 0);

        _output.Dock = DockStyle.Fill;
        _output.BackColor = Bg;
        _output.ForeColor = Fg;
        _output.BorderStyle = BorderStyle.None;
        _output.ReadOnly = true;
        _output.Font = new Font("Segoe UI", 9.5f);
        _output.DetectUrls = false;
        _output.WordWrap = true;

        Controls.Add(_output);
        Controls.Add(manual);
        Controls.Add(modePanel);
        Controls.Add(_kbLine);
        Controls.Add(top);
        Controls.Add(_modelLine);
        ShowIdleText();
    }

    private static void StyleMainButton(Button b, Color color)
    {
        b.FlatStyle = FlatStyle.Flat;
        b.FlatAppearance.BorderColor = color;
        b.BackColor = PanelBg;
        b.ForeColor = Fg;
        b.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
        b.Cursor = Cursors.Hand;
    }
    private static void StyleSmallButton(Button b)
    {
        b.FlatStyle = FlatStyle.Flat;
        b.FlatAppearance.BorderColor = Color.FromArgb(55, 66, 82);
        b.BackColor = PanelBg;
        b.ForeColor = Fg;
        b.Font = new Font("Segoe UI", 8.5f);
        b.Cursor = Cursors.Hand;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
    }
    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        RegisterHotkeys();
    }

    private void RegisterHotkeys()
    {
        void Bind(int id, string key, string name)
        {
            if (Enum.TryParse<Keys>(key, out var k))
            {
                bool ok = Native.RegisterHotKey(Handle, id, MOD_NOREPEAT, (uint)k);
                Log.Info("registerHotkeys()", $"{key} ({name}) → {(ok ? "OK" : "FAIL")}");
            }
        }
        Bind(HotkeySync, Config.Hotkeys["sync"], "sync");
        Bind(HotkeyAnalyze, Config.Hotkeys["analyze"], "analyze");
        Bind(HotkeyScout, Config.Hotkeys["scout"], "scout");
        Bind(HotkeyNew, Config.Hotkeys["newGame"], "newGame");
        Bind(HotkeyToggle, Config.Hotkeys["toggle"], "toggle");
    }
    private void UnregisterHotkeys()
    {
        for (int id = HotkeySync; id <= HotkeyToggle; id++)
            try { Native.UnregisterHotKey(Handle, id); } catch { }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_HOTKEY)
        {
            int id = m.WParam.ToInt32();
            if (id == HotkeySync) _ = SyncAsync();
            else if (id == HotkeyAnalyze) _ = AnalyzeAsync("analyze");
            else if (id == HotkeyScout) _ = AnalyzeAsync("scout");
            else if (id == HotkeyNew) _ = NewGameAsync();
            else if (id == HotkeyToggle) { if (Visible) Hide(); else { Show(); BringToFront(); } }
            return;
        }
        base.WndProc(ref m);
    }

    private void SetBusy(bool busy)
    {
        _busy = busy;
        _btnAnalyze.Enabled = _btnScout.Enabled = _btnSync.Enabled = _btnNew.Enabled = !busy;
        _btnCancel.Visible = busy;
        if (!busy) _progressPanel.Visible = false;
        UpdateStatus();
    }

    private void ShowProgress(string text)
    {
        _progressPanel.Visible = true;
        _progressLabel.Text = text ?? "";
        _statusLine.Text = text ?? "";
    }

    private void UpdateStatus()
    {
        var prefix = _matchNumber != null ? $"Ván #{_matchNumber} · " : "";
        if (!_busy) _statusLine.Text = prefix + "Chụp ảnh khi anh cần gợi ý — bấm Phân tích (F8) hoặc Soi lobby (F9)";
    }

    private void ReloadKb()
    {
        try
        {
            if (!Kb.Exists(Config.KbDir))
            {
                _kb = null;
                _readyPill.Text = "CHƯA NẠP";
                _readyPill.ForeColor = Warn;
                _kbLine.Text = "Chưa có kho tri thức — bấm Nạp tri thức (F5).";
            }
            else
            {
                _kb = Kb.Load(Config.KbDir);
                var stale = _kb.SyncedAt != null && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - _kb.SyncedAt > 3600 * 1000;
                _readyPill.Text = stale ? "READY (cũ)" : "READY";
                _readyPill.ForeColor = stale ? Warn : Ok;
                _kbLine.Text = $"{_kb.SetName} · patch {_kb.Patch} · {_kb.Comps.Count} comp · {_kb.Augments.Count} augment · nạp {DateTimeOffset.FromUnixTimeMilliseconds(_kb.SyncedAt ?? 0).LocalDateTime:HH:mm}";
            }
            var route = Vision.RouteInfo() as dynamic;
            _modelLine.Text = $"📤 Gửi ảnh tới: {(Vision.OpenRouterAvailable ? "OpenRouter · " + Config.OpenRouterModels[0] : "OpenCode local · " + Config.OpenCodeModels[0])} · F7 ẩn/hiện";
        }
        catch (Exception e)
        {
            Log.Error("ReloadKb()", "load KB lỗi", e);
        }
    }

    private async Task ApplyPreparedMatchIfAnyAsync()
    {
        var p = MatchSetup.Consume();
        if (p == null) return;
        if (_matchStarted) History.FinalizeMatch(_session.Id, "setup ván mới", _lastState);
        _session = SessionStore.NewSession(p.RequestedAt != 0 ? p.RequestedAt : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        if (!string.IsNullOrEmpty(p.SessionId)) _session.Id = p.SessionId;
        _lastState = null; _lastAdvice = null; _lastShotHash = null; _lastAnalysisAt = null;
        _matchStarted = false; _matchFinalized = true;
        _matchNumber = p.MatchNumber;
        SessionStore.Save(_session);
        Log.Step("applyPreparedMatchIfAny()", "áp dụng SETUP VÁN MỚI từ marker", new { matchNumber = _matchNumber, sessionId = _session.Id, note = p.Note });
        UpdateStatus();
        ShowProgress($"🆕 Đã setup Ván #{_matchNumber ?? 0} — vào trận tới mốc quan trọng rồi bấm 🎯 Phân tích (F8) nha anh.");
    }

    private void EnsureMatchRecord()
    {
        if (_matchStarted) return;
        _matchStarted = true;
        _matchFinalized = false;
        try
        {
            var n = _matchNumber ?? History.NextMatchNumber();
            _matchNumber = n;
            History.StartMatch(_session.Id, _session.StartedAt, n, _kb?.Patch);
        }
        catch (Exception e) { Log.Warn("ensureMatchRecord()", "không ghi được match.json: " + e.Message); }
    }

    private void CancelCurrent()
    {
        try { _cts?.Cancel(); } catch { }
        ShowProgress("⏹ Đang dừng…");
    }

    private static string HashFile(string file)
    {
        try
        {
            using var sha = SHA1.Create();
            using var fs = File.OpenRead(file);
            return Convert.ToHexString(sha.ComputeHash(fs));
        }
        catch { return null; }
    }

    private async Task AnalyzeAsync(string mode)
    {
        if (_busy) return;
        await ApplyPreparedMatchIfAnyAsync();
        if (_kb == null) { await EnsureKbAsync(); if (_kb == null) return; }
        _cts = new CancellationTokenSource();
        var ct = _cts.Token;
        SetBusy(true);
        try
        {
            Log.Step("doAnalyze()", $"bắt đầu (mode={mode})", new { sessionId = _session.Id });
            ShowProgress(mode == "scout" ? "1/3 Đang chụp bàn đối thủ…" : "1/3 Đang chụp màn hình game…");
            var (shot, win, capErr) = await GameCapture.CaptureToFileAsync(this, mode == "scout" ? "scout" : "shot", _session.Id, ct);
            if (shot == null) { ShowProgress("⚠️ " + capErr); return; }
            if (mode == "scout")
            {
                ShowProgress("2/3 Đang đọc bàn đối thủ…");
                var (scout, serr, _, model, provider, cancelled) = await Vision.ParseScoutAsync(shot, _kb, ct);
                if (cancelled) return;
                if (scout == null || !scout.IsScout || scout.Units.Count == 0)
                {
                    ShowProgress("⚠️ Ảnh này không phải bàn đối thủ (hoặc chưa thấy tướng). Anh mở bàn người khác rồi bấm F9 lại nhé.");
                    Log.Warn("doAnalyze(scout)", "không phải bàn đối thủ", new { provider, model });
                    return;
                }
                var scoutState = new GameState
                {
                    ScreenType = "scout", Stage = _lastState?.Stage, Round = _lastState?.Round, RoundId = _lastState?.RoundId,
                    ScoutedPlayer = new ScoutedPlayer { Name = scout.PlayerName, Units = scout.Units, Traits = scout.Traits },
                };
                ShowProgress("3/3 Em đang cập nhật lobby & phân tích…");
                var advice = Advisor.Analyze(scoutState, _kb, _session, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                SessionStore.Save(_session);
                RenderAdvice(advice);
                Log.Ok("doAnalyze(scout)", "xong", new { player = scout.PlayerName, units = scout.Units.Count });
                return;
            }
            var hash = Config.CacheSameShot ? HashFile(shot) : null;
            if (hash != null && hash == _lastShotHash && _lastAdvice != null)
            {
                Log.Info("doAnalyze()", "ảnh trùng lần phân tích trước — dùng lại kết quả, bỏ qua vision", new { roundId = _lastState?.RoundId });
                RenderAdvice(_lastAdvice);
                ShowProgress("📸 Ảnh không đổi so với lần trước — dùng lại kết quả, không tốn token nha anh.");
                return;
            }
            ShowProgress("2/3 Em đang đọc trận từ ảnh…");
            var res = await Vision.ParseScreenAsync(shot, _kb, _session.OpencodeSessionId, ct);
            if (res.Cancelled) return;
            if (res.Error != null || res.State == null) { ShowProgress("❌ Đọc ảnh lỗi: " + (res.Error ?? "không có JSON")); Log.Error("doAnalyze()", "parse lỗi", null, new { res.Error }); return; }
            if (!string.IsNullOrEmpty(res.SessionId)) _session.OpencodeSessionId = res.SessionId;
            _lastShotHash = hash;
            var state = Advisor.NormalizeState(res.State);
            _lastState = state;
            EnsureMatchRecord();
            ShowProgress("3/3 Em đang phân tích vòng & viết lời khuyên…");
            var adv = Advisor.Analyze(state, _kb, _session, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            if (adv.Scout.Need && state.ScoutedPlayer == null && state.ScreenType != "scout")
                adv.Warnings.Add("Chưa soi lobby — anh mở bàn đối thủ rồi bấm 👁 Soi lobby (F9) nha (mỗi lần 1 ảnh, tiết kiệm token).");
            _lastAdvice = adv;
            _lastAnalysisAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            SessionStore.Save(_session);
            RenderAdvice(adv);
            Log.Ok("doAnalyze()", "xong", new { roundId = adv.Header.RoundId, top = adv.Frame.Candidates.FirstOrDefault()?.Name, finalComp = adv.FinalComp?.Name, augmentPick = adv.Augment?.Picks.FirstOrDefault()?.Name });
        }
        catch (OperationCanceledException)
        {
            Log.Info("doAnalyze()", "đã dừng theo yêu cầu");
            ShowProgress("⏹ Đã dừng.");
        }
        catch (Exception e)
        {
            Log.Error("doAnalyze()", "lỗi", e);
            ShowProgress("❌ " + e.Message);
        }
        finally
        {
            SetBusy(false);
            UpdateStatus();
        }
    }

    private async Task EnsureKbAsync()
    {
        if (Kb.Exists(Config.KbDir)) { ReloadKb(); return; }
        ShowProgress("Chưa có KB — đang nạp tri thức lần đầu…");
        await SyncAsync();
    }

    private async Task SyncAsync()
    {
        if (_busy) return;
        SetBusy(true);
        ShowProgress("🔄 Đang nạp kho tri thức MetaTFT…");
        try
        {
            Log.Step("doSync()", "bắt đầu nạp tri thức", new { oldPatch = _kb?.Patch });
            var meta = await MetaSync.RunSyncAsync(force: true, log: m =>
            {
                if (!IsDisposed) BeginInvoke(new Action(() => ShowProgress(m)));
            }, kbDir: Config.KbDir);
            ReloadKb();
            ShowProgress($"✅ Đã nạp KB: set {JsonUtil.Str(meta, "set")} · patch {JsonUtil.Str(meta, "patch")}");
            Log.Ok("doSync()", "xong", new { patch = _kb?.Patch });
        }
        catch (Exception e)
        {
            Log.Error("doSync()", "nạp tri thức lỗi", e);
            ShowProgress("❌ Nạp tri thức lỗi: " + e.Message);
        }
        finally { SetBusy(false); UpdateStatus(); }
    }

    private async Task NewGameAsync()
    {
        if (_busy) return;
        if (MatchSetup.Read() != null) { await ApplyPreparedMatchIfAnyAsync(); ShowIdleText("Trận mới sẵn sàng nè anh 🎮"); return; }
        if (_matchStarted) History.FinalizeMatch(_session.Id, "trận mới", _lastState);
        _session = SessionStore.NewSession();
        _lastState = null; _lastAdvice = null; _lastShotHash = null; _lastAnalysisAt = null;
        _matchStarted = false; _matchFinalized = true; _matchNumber = null;
        SessionStore.Save(_session);
        Log.Info("newGame()", "trận mới", new { oldSession = _session.Id });
        ShowIdleText("Trận mới sẵn sàng nè anh 🎮");
        UpdateStatus();
    }

    private void ShowIdleText(string title = "Sẵn sàng nè anh")
    {
        _output.Clear();
        AppendLine(title, Fg, true, 11.5f);
        AppendLine("Vào trận, tới thời điểm quan trọng (planning, augment, carousel, sau roll…) thì bấm 🎯 Phân tích (F8). Mở bàn đối thủ thì bấm 👁 Soi lobby (F9).", Muted);
    }

    private void AppendLine(string text, Color? colorOpt = null, bool bold = false, float size = 9.5f)
    {
        if (IsDisposed) return;
        var color = colorOpt ?? Fg;
        _output.SelectionStart = _output.TextLength;
        _output.SelectionLength = 0;
        _output.SelectionColor = color;
        _output.SelectionFont = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular);
        _output.AppendText(text + Environment.NewLine);
    }

    private void RenderAdvice(Advice advice)
    {
        if (IsDisposed) return;
        _output.SuspendLayout();
        try
        {
            _output.Clear();
            var h = advice.Header;
            var round = $"{h.RoundId ?? "?"} · {h.RoundLabel ?? ""}";
            AppendLine("📊 " + round, Accent, true, 11.5f);
            var chips = new List<string>();
            if (h.Level != null) chips.Add($"Lv {(int)h.Level}");
            if (h.Gold != null) chips.Add($"{(int)h.Gold} vàng");
            if (h.Hp != null) chips.Add($"{(int)h.Hp} máu");
            if (h.EstClock != null) chips.Add($"~{h.EstClock} phút");
            if (h.TimeLeftSec != null) chips.Add($"⏳ còn {(int)h.TimeLeftSec}s");
            if (chips.Count > 0) AppendLine(string.Join("  ·  ", chips), Fg);
            foreach (var m in h.DecisionMoments ?? new()) AppendLine(m, Warn, true);
            foreach (var w in advice.Warnings ?? new()) AppendLine("⚠️ " + w, Warn);

            if (advice.Actions?.Count > 0)
            {
                AppendLine("");
                AppendLine("⚡ Việc nên làm ngay", Accent, true, 10.5f);
                foreach (var a in advice.Actions) AppendLine((a.Urgent ? "🔴 " : "• ") + a.Text, a.Urgent ? Warn : Fg);
            }
            if (advice.Augment != null)
            {
                AppendLine("");
                AppendLine("🎁 Augment" + (advice.Augment.Critical ? " ★★★" : ""), Accent, true, 10.5f);
                if (!string.IsNullOrEmpty(advice.Augment.Note)) AppendLine(advice.Augment.Note, Warn);
                var order = new Dictionary<string, int> { ["pick"] = 0, ["alt"] = 1, ["avoid"] = 2 };
                foreach (var p in advice.Augment.Picks.OrderBy(x => order.TryGetValue(x.Verdict, out var o) ? o : 3))
                {
                    var badge = p.Verdict == "pick" ? "✅ NÊN CHỌN" : p.Verdict == "alt" ? "Dự phòng" : "Tránh";
                    var col = p.Verdict == "pick" ? Ok : p.Verdict == "alt" ? Fg : Muted;
                    AppendLine($"{badge} · {p.Name} {(p.Tier != null ? $"[{p.Tier}]" : "")} · {p.Score:0.00}", col, p.Verdict == "pick");
                    AppendLine("   " + p.Why, Muted);
                }
            }
            if (advice.FinalComp != null)
            {
                var fc = advice.FinalComp;
                AppendLine("");
                AppendLine("🏆 Chốt đội hình: " + fc.Name, Ok, true, 10.5f);
                AppendLine($"Top4 {fc.Stats.Top4Rate * 100:0.0}% · Win {fc.Stats.WinRate * 100:0.0}% · Roll lv {fc.RollLevel}{(string.IsNullOrEmpty(fc.Levelling) ? "" : " · " + fc.Levelling)}", Muted);
                AppendLine("Tướng: " + string.Join(", ", fc.Units.Select(u => $"{u.Name} {u.Target}")), Fg);
                if (fc.Carry != null)
                {
                    AppendLine("Carry: " + fc.Carry.Name, Fg, true);
                    foreach (var b in fc.Carry.Builds) AppendLine("   " + string.Join(" + ", b.Items) + $" ({b.Count:0} trận)", Muted);
                }
                if (fc.EarlyFrame?.Count > 0) AppendLine("Khung sớm: " + string.Join(", ", fc.EarlyFrame), Muted);
                foreach (var r in fc.Reasons ?? new()) AppendLine("• " + r, Muted);
            }
            else if (advice.Frame?.Candidates?.Count > 0)
            {
                AppendLine("");
                AppendLine("🧩 Khung đội gợi ý" + (advice.Frame.Provisional ? " (chưa chốt)" : ""), Accent, true, 10.5f);
                int idx = 0;
                foreach (var c in advice.Frame.Candidates)
                {
                    idx++;
                    AppendLine($"#{idx} {c.Name} · {c.Score:0.000} · Top4 {c.Top4Rate * 100:0.0}%{(c.Contest > 0 ? $" · bị tranh {c.Contest}" : "")}", idx == 1 ? Fg : Muted, idx == 1);
                    if (c.Reasons?.Count > 0) AppendLine("   " + string.Join(" · ", c.Reasons), Muted);
                    if (c.Carry != null) AppendLine($"   Carry: {c.Carry.Name}" + (c.Carry.Items.Count > 0 ? " — " + string.Join(" + ", c.Carry.Items.Take(3)) : ""), Muted);
                }
            }
            if (advice.Lobby != null)
            {
                AppendLine("");
                AppendLine("👀 Lobby", Accent, true, 10.5f);
                if (advice.Lobby.Scouted.Count == 0) AppendLine("Chưa có thông tin đối thủ — bấm F9 khi mở bàn đối thủ.", Muted);
                foreach (var s in advice.Lobby.Scouted) AppendLine($"• {s.Player} → {s.CompName ?? "?"}", Fg);
                foreach (var n in advice.Lobby.Notes) AppendLine("• " + n, Muted);
            }
            if (advice.PivotNote != null) AppendLine(advice.PivotNote, Warn);
            AppendLine("");
            AppendLine($"KB {advice.Meta.Set} · patch {advice.Meta.Patch}", Muted);
            _output.SelectionStart = 0;
            _output.ScrollToCaret();
        }
        finally { _output.ResumeLayout(); }
    }
}

public static class Program
{
    [STAThread]
    public static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}
