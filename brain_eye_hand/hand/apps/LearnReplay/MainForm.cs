using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace LearnReplay
{
    public class MainForm : Form
    {
        private const int HotkeyIdF9 = 1;

        private Button _btnHoc;
        private Button _btnPhanTich;
        private Button _btnKhamPha;
        private Button _btnThucHien;
        private TextBox _txtLenh;
        private Label _lblStatus;
        private Label _lblAnh;
        private PictureBox _picAnh;
        private RichTextBox _txtOutput;

        private readonly InputRecorder _recorder = new InputRecorder();
        private readonly OpenRouterClient _llm;
        private readonly FlowAnalyzer _analyzer;
        private readonly FlowRunner _runner;

        private LearnSession _learn;
        private FlowData _flow;
        private ExploreData _explore;
        private bool _busy;
        private volatile bool _stopRequested;
        private Bitmap _currentImage;
        private string _pendingSkillName = "";

        public MainForm()
        {
            AppPaths.Ensure();
            Text = "LearnReplay — Học / Phân tích / Khám phá";
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(1080, 780);
            MinimumSize = new Size(900, 620);
            Font = new Font("Segoe UI", 9.5f);

            _llm = new OpenRouterClient();
            _analyzer = new FlowAnalyzer(_llm);
            _runner = new FlowRunner(_llm, OnStatusFromThread, OnScreenshotFromThread, OnAnswerFromThread, () => _stopRequested);

            BuildUi();
            LoadSavedData();

            Load += MainForm_Load;
            FormClosing += MainForm_FormClosing;
        }

        private void BuildUi()
        {
            var table = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 5,
                Padding = new Padding(10)
            };
            table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            table.RowStyles.Add(new RowStyle(SizeType.Absolute, 58));
            table.RowStyles.Add(new RowStyle(SizeType.Absolute, 30));
            table.RowStyles.Add(new RowStyle(SizeType.Absolute, 52));
            table.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            table.RowStyles.Add(new RowStyle(SizeType.Absolute, 200));
            Controls.Add(table);

            // Row 0: buttons
            var flowButtons = new FlowLayoutPanel
            {
                Dock = DockStyle.Fill,
                FlowDirection = FlowDirection.LeftToRight,
                WrapContents = false,
                Padding = new Padding(0, 6, 0, 0)
            };
            _btnHoc = MakeButton("Học", 130);
            _btnPhanTich = MakeButton("Phân tích", 130);
            _btnKhamPha = MakeButton("Khám phá", 130);
            _btnHoc.Click += BtnHoc_Click;
            _btnPhanTich.Click += BtnPhanTich_Click;
            _btnKhamPha.Click += BtnKhamPha_Click;
            flowButtons.Controls.Add(_btnHoc);
            flowButtons.Controls.Add(_btnPhanTich);
            flowButtons.Controls.Add(_btnKhamPha);
            var lblHotkey = new Label
            {
                Text = "F9: dừng khẩn cấp",
                AutoSize = true,
                ForeColor = Color.DarkRed,
                Margin = new Padding(14, 13, 0, 0)
            };
            flowButtons.Controls.Add(lblHotkey);
            table.Controls.Add(flowButtons, 0, 0);

            // Row 1: status
            _lblStatus = new Label
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                Text = "Sẵn sàng.",
                AutoEllipsis = true
            };
            table.Controls.Add(_lblStatus, 0, 1);

            // Row 2: command box
            var cmdPanel = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 3,
                RowCount = 1,
                Margin = new Padding(0, 2, 0, 2)
            };
            cmdPanel.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            cmdPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            cmdPanel.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            var lblCmd = new Label { Text = "Kĩ năng / lệnh mới:", AutoSize = true, Anchor = AnchorStyles.Left, Margin = new Padding(0, 8, 8, 0) };
            _txtLenh = new TextBox { Dock = DockStyle.Fill, Margin = new Padding(0, 6, 8, 6) };
            _txtLenh.KeyDown += TxtLenh_KeyDown;
            _btnThucHien = MakeButton("Thực hiện lệnh", 150);
            _btnThucHien.Margin = new Padding(0, 2, 0, 2);
            _btnThucHien.Click += BtnThucHien_Click;
            cmdPanel.Controls.Add(lblCmd, 0, 0);
            cmdPanel.Controls.Add(_txtLenh, 1, 0);
            cmdPanel.Controls.Add(_btnThucHien, 2, 0);
            table.Controls.Add(cmdPanel, 0, 2);

            // Row 3: screenshot preview
            var picPanel = new Panel { Dock = DockStyle.Fill, BorderStyle = BorderStyle.FixedSingle };
            _lblAnh = new Label
            {
                Dock = DockStyle.Top,
                Height = 24,
                TextAlign = ContentAlignment.MiddleLeft,
                Text = "Ảnh chụp gần nhất (Khám phá / Thực hiện lệnh)",
                BackColor = Color.FromArgb(240, 240, 240),
                Padding = new Padding(6, 0, 0, 0)
            };
            _picAnh = new PictureBox
            {
                Dock = DockStyle.Fill,
                SizeMode = PictureBoxSizeMode.Zoom,
                BackColor = Color.FromArgb(25, 25, 25)
            };
            picPanel.Controls.Add(_picAnh);
            picPanel.Controls.Add(_lblAnh);
            table.Controls.Add(picPanel, 0, 3);

            // Row 4: output/status details
            _txtOutput = new RichTextBox
            {
                Dock = DockStyle.Fill,
                ReadOnly = true,
                BackColor = Color.FromArgb(250, 250, 250),
                Font = new Font("Consolas", 9f),
                BorderStyle = BorderStyle.FixedSingle
            };
            table.Controls.Add(_txtOutput, 0, 4);
        }

        private static Button MakeButton(string text, int width)
        {
            return new Button
            {
                Text = text,
                Width = width,
                Height = 40,
                FlatStyle = FlatStyle.System,
                Margin = new Padding(0, 0, 8, 0)
            };
        }

        private void MainForm_Load(object sender, EventArgs e)
        {
            NativeMethods.RegisterHotKey(Handle, HotkeyIdF9, 0, NativeMethods.VK_F9);
            FlowLogger.Shared.Log("system", "system.start", "ok", new Dictionary<string, object>
            {
                { "app", "LearnReplay" },
                { "app_version", Application.ProductVersion },
                { "env_path", DotEnv.EnvPath },
                { "log_path", FlowLogger.Shared.LogPath },
                { "OPENROUTER_API_KEY", DotEnv.Has("OPENROUTER_API_KEY") ? "SET" : "EMPTY" },
                { "OPENROUTER_MODEL", DotEnv.Get("OPENROUTER_MODEL") },
                { "OPENROUTER_VISION_MODEL", DotEnv.Get("OPENROUTER_VISION_MODEL") },
                { "OPENROUTER_BASE_URL", DotEnv.Get("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1") }
            });

            AppendOutput("LearnReplay sẵn sàng. Log: " + FlowLogger.Shared.LogPath);
            if (!_llm.IsConfigured)
                AppendOutput("CẢNH BÁO: thiếu OPENROUTER_API_KEY hoặc OPENROUTER_VISION_MODEL trong .env — các nút phân tích/lệnh sẽ lỗi.");
            if (_learn != null) AppendOutput("Đã nạp lần học cũ: " + _learn.Actions.Count + " hành động.");
            if (_flow != null) AppendOutput("Đã nạp flow cũ: " + _flow.Name + " (" + _flow.Steps.Count + " bước, vision=" + _flow.Steps.FindAll(s => s.VisionNeeded).Count + ").");
            UpdateButtons();
        }

        private void MainForm_FormClosing(object sender, FormClosingEventArgs e)
        {
            try { NativeMethods.UnregisterHotKey(Handle, HotkeyIdF9); } catch { }
            if (_recorder.IsRecording)
            {
                try { StopLearning(); } catch { }
            }
            FlowLogger.Shared.Log("system", "system.stop", "ok", new Dictionary<string, object> { { "app", "LearnReplay" } });
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == NativeMethods.WM_HOTKEY && m.WParam.ToInt32() == HotkeyIdF9)
            {
                _stopRequested = true;
                FlowLogger.Shared.Log("system", "system.hotkey", "ok", new Dictionary<string, object>
                {
                    { "key", "F9" },
                    { "recording", _recorder.IsRecording },
                    { "busy", _busy }
                });
                if (_recorder.IsRecording)
                {
                    StopLearning();
                }
                else
                {
                    SafeUi(() =>
                    {
                        AppendOutput("F9: dừng khẩn cấp!");
                        _lblStatus.Text = "Đã bấm F9 — dừng khẩn cấp.";
                    });
                }
                return;
            }
            base.WndProc(ref m);
        }

        private void LoadSavedData()
        {
            try
            {
                _learn = DataStore.Load<LearnSession>(AppPaths.LearnFile);
                _flow = DataStore.Load<FlowData>(AppPaths.FlowFile);
                _explore = DataStore.Load<ExploreData>(AppPaths.ExploreFile);
                if (_flow != null && _learn != null && _flow.SourceLearnId != _learn.Id) _flow = null;
                if (_explore != null && _learn != null && _explore.SourceLearnId != _learn.Id) _explore = null;
            }
            catch { }
        }

        private void UpdateButtons()
        {
            bool rec = _recorder.IsRecording;
            _btnHoc.Text = rec ? "Dừng học (F9)" : "Học";
            _btnHoc.Enabled = !_busy;
            _btnPhanTich.Enabled = !_busy && !rec && _learn != null && _learn.Actions != null && _learn.Actions.Count > 0;
            _btnKhamPha.Enabled = !_busy && !rec && _flow != null && _flow.LogAnalyzed && _flow.Steps.Count > 0;
            bool canCommand = ReplayLogic.CanRunCommand(_flow, _busy, rec);
            _btnThucHien.Enabled = canCommand;
            // Textbox luôn cho gõ: trước khi học = tên kĩ năng (vd "mua tướng"), sau khi học = lệnh mới.
            _txtLenh.Enabled = !_busy && !rec;
        }

        private void SetStatus(string text)
        {
            SafeUi(() => { _lblStatus.Text = text; });
        }

        private void AppendOutput(string line)
        {
            if (IsDisposed || !IsHandleCreated) return;
            if (InvokeRequired) { BeginInvoke(new Action<string>(AppendOutput), line); return; }
            try
            {
                _txtOutput.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + line + Environment.NewLine);
                _txtOutput.SelectionStart = _txtOutput.TextLength;
                _txtOutput.ScrollToCaret();
            }
            catch { }
        }

        private void SafeUi(Action action)
        {
            try
            {
                if (IsDisposed || !IsHandleCreated) return;
                if (InvokeRequired) BeginInvoke(action);
                else action();
            }
            catch { }
        }

        private void OnStatusFromThread(string text)
        {
            SafeUi(() => { _lblStatus.Text = text; });
        }

        private void OnAnswerFromThread(string text)
        {
            SafeUi(() => { AppendOutput(text); });
        }

        private void OnScreenshotFromThread(string path, string caption)
        {
            SafeUi(() =>
            {
                try
                {
                    Bitmap img = ScreenCapture.LoadCopy(path);
                    if (_currentImage != null) { _picAnh.Image = null; _currentImage.Dispose(); }
                    _currentImage = img;
                    _picAnh.Image = _currentImage;
                    _lblAnh.Text = caption ?? "Ảnh chụp gần nhất";
                }
                catch { }
                ScreenshotPreviewForm.ShowPreview(this, path, caption);
            });
        }

        private void BtnHoc_Click(object sender, EventArgs e)
        {
            if (_busy) return;
            if (_recorder.IsRecording) StopLearning();
            else StartLearning();
        }

        private void StartLearning()
        {
            try
            {
                // Tên kĩ năng = nội dung textbox lúc bấm Học (vd "mua tướng"). Mỗi task học = 1 kĩ năng.
                string skillName = (_txtLenh.Text ?? "").Trim();
                if (skillName.Length == 0) skillName = "kĩ năng";
                _pendingSkillName = skillName;

                // Ấn Học = reset lại mọi thứ từ đầu (learn/flow/explore/screenshots/UI) — giữ textbox tên kĩ năng.
                ResetEverythingForNewLearn();

                _stopRequested = false;
                _recorder.Start();
                FlowLogger.Shared.Log("hand", "hand.skill.learn.start", "ok", new Dictionary<string, object>
                {
                    { "skill_name", skillName },
                    { "skill_slug", SkillStore.Slugify(skillName) },
                    { "skills_dir", AppPaths.SkillsDir }
                });
                _lblStatus.Text = "Đang học kĩ năng \"" + skillName + "\"... chuyển sang app đích làm thao tác; bấm Dừng học hoặc F9 để kết thúc.";
                AppendOutput("Bắt đầu ghi (Học) kĩ năng \"" + skillName + "\" — đã reset toàn bộ dữ liệu cũ.");
                UpdateButtons();
            }
            catch (Exception ex)
            {
                HandleError("Bắt đầu học", ex);
            }
        }

        private void ResetEverythingForNewLearn()
        {
            _learn = null;
            _flow = null;
            _explore = null;
            _stopRequested = false;

            ScreenshotPreviewForm.CloseCurrent();

            if (_currentImage != null)
            {
                try { _picAnh.Image = null; _currentImage.Dispose(); } catch { }
                _currentImage = null;
            }
            try { _picAnh.Image = null; } catch { }
            _lblAnh.Text = "Ảnh chụp gần nhất (Khám phá / Thực hiện lệnh)";
            // Giữ textbox: nếu đang gõ tên kĩ năng ("mua tướng") thì không xoá khi bắt đầu học.
            if (IsHandleCreated && !IsDisposed) _txtOutput.Clear();

            Dictionary<string, object> cleared = SessionReset.ClearAll(AppPaths.Root);
            FlowLogger.Shared.Log("hand", "hand.learn.reset", "ok", cleared);
            AppendOutput("Đã reset: files=" + cleared["deleted_files"] + ", screenshots=" + cleared["deleted_screenshots"] +
                         ", errors=" + cleared["errors"]);
        }

        private void StopLearning()
        {
            try
            {
                if (!_recorder.IsRecording) return;
                LearnSession session = _recorder.Stop();
                session.SkillName = string.IsNullOrWhiteSpace(_pendingSkillName) ? "kĩ năng" : _pendingSkillName;
                session.Actions = ActionBuilder.Build(session);
                _learn = session;
                _flow = null;
                _explore = null;
                try { if (File.Exists(AppPaths.FlowFile)) File.Delete(AppPaths.FlowFile); } catch { }
                try { if (File.Exists(AppPaths.ExploreFile)) File.Delete(AppPaths.ExploreFile); } catch { }
                DataStore.Save(AppPaths.LearnFile, session);

                var logActions = new List<object>();
                foreach (LearnAction a in session.Actions)
                {
                    var d = new Dictionary<string, object>
                    {
                        { "kind", a.Kind },
                        { "x", a.X }, { "y", a.Y }, { "button", a.Button },
                        { "vk", a.Vk }, { "key", a.Key }, { "modifiers", a.Modifiers },
                        { "delay_ms", a.DelayMs },
                        { "window_title", a.WindowTitle },
                        { "window_class", a.WindowClass },
                        { "process_name", a.ProcessName },
                        { "process_path", a.ProcessPath }
                    };
                    if (a.Kind == "type_text")
                    {
                        d["text_length"] = (a.Text ?? "").Length;
                        d["text_hash"] = JsonUtil.ShortHash(a.Text ?? "");
                    }
                    logActions.Add(d);
                }
                TargetAppInfo targetApp = ReplayLogic.DetectTargetAppFromActions(session.Actions);
                var appLog = targetApp != null ? new Dictionary<string, object>
                {
                    { "name", targetApp.Name },
                    { "exe_path", targetApp.ExePath },
                    { "window_title", targetApp.WindowTitle },
                    { "window_class", targetApp.WindowClass }
                } : null;
                FlowLogger.Shared.Log("hand", "hand.learn.target_app", targetApp != null ? "ok" : "warn", new Dictionary<string, object>
                {
                    { "session_id", session.Id },
                    { "target_app", appLog }
                });
                FlowLogger.Shared.Log("hand", "hand.learn.saved", "ok", new Dictionary<string, object>
                {
                    { "session_id", session.Id },
                    { "skill_name", session.SkillName },
                    { "skill_slug", SkillStore.Slugify(session.SkillName) },
                    { "raw_events", session.Events.Count },
                    { "actions_count", session.Actions.Count },
                    { "target_app", appLog },
                    { "actions", logActions }
                });
                AppendOutput("Đã học xong kĩ năng \"" + session.SkillName + "\": " + session.Actions.Count + " hành động. Bấm Phân tích để lưu thành kĩ năng cho app.");
                if (targetApp != null)
                {
                    AppendOutput("App đích: " + (targetApp.Name ?? "?") + " | path=" + (targetApp.ExePath ?? "?") +
                                 " | window=\"" + (targetApp.WindowTitle ?? "") + "\"");
                }
                else
                {
                    AppendOutput("Chưa nhận diện được app đích (không đọc được đường dẫn tiến trình) — sẽ dựa vào window title khi replay.");
                }
                foreach (LearnAction a in session.Actions) AppendOutput("  " + a.Describe());
                _lblStatus.Text = "Đã học " + session.Actions.Count + " hành động. Bấm Phân tích.";
            }
            catch (Exception ex)
            {
                HandleError("Dừng học", ex);
            }
            finally
            {
                UpdateButtons();
            }
        }

        private async void BtnPhanTich_Click(object sender, EventArgs e)
        {
            if (_busy) return;
            if (_learn == null || _learn.Actions == null || _learn.Actions.Count == 0)
            {
                MessageBox.Show("Chưa có dữ liệu học. Hãy bấm Học trước.", "LearnReplay", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (!_llm.IsConfigured)
            {
                MessageBox.Show("Thiếu OPENROUTER_API_KEY / OPENROUTER_VISION_MODEL trong .env", "LearnReplay", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            _busy = true;
            _stopRequested = false;
            UpdateButtons();
            try
            {
                bool stage1 = _flow == null || _flow.SourceLearnId != _learn.Id || !_flow.LogAnalyzed;
                if (stage1)
                {
                    SetStatus("Đang phân tích log học bằng LLM...");
                    AppendOutput("> Phân tích log học (LLM)...");
                    FlowData flow = await _analyzer.AnalyzeLearnLogAsync(_learn);
                    _flow = flow;
                    _explore = null;
                    string skillDir = SkillStore.SaveSkill(flow, _learn);
                    FlowLogger.Shared.Log("hand", "hand.skill.saved", "ok", new Dictionary<string, object>
                    {
                        { "skill_name", flow.SkillName },
                        { "skill_slug", flow.SkillSlug },
                        { "skill_dir", skillDir },
                        { "steps_count", flow.Steps.Count },
                        { "vision_steps", flow.Steps.FindAll(s => s.VisionNeeded).Count }
                    });
                    AppendOutput("⭐ Đã lưu kĩ năng \"" + flow.SkillName + "\" cho app TFT: " + skillDir);
                    AppendOutput("Flow: " + flow.Name + " — " + flow.Summary);
                    if (flow.TargetApp != null)
                        AppendOutput("App đích: " + (flow.TargetApp.Name ?? "?") + " | path=" + (flow.TargetApp.ExePath ?? "?") +
                                     " | window=\"" + (flow.TargetApp.WindowTitle ?? "") + "\"");
                    foreach (FlowParameter p in flow.Parameters)
                        AppendOutput("  param " + p.Name + " = \"" + p.Default + "\" — " + p.Description);
                    for (int i = 0; i < flow.Steps.Count; i++)
                    {
                        FlowStep s = flow.Steps[i];
                        AppendOutput("  bước " + s.Id + " [" + i + "] " + s.Description +
                                     (s.Param != null ? " (param=" + s.Param + ")" : "") +
                                     (s.VisionNeeded ? "  << CẦN MẮT: " + s.VisionPrompt : ""));
                    }
                    SetStatus("Đã phân tích log: " + flow.Steps.Count + " bước, " + flow.Steps.FindAll(s => s.VisionNeeded).Count + " bước cần mắt. Có thể nhập lệnh mới hoặc bấm Khám phá.");
                }
                else if (_explore != null && _explore.Shots != null && _explore.SourceLearnId == _learn.Id &&
                         (!_flow.VisualAnalyzed || string.CompareOrdinal(_explore.CreatedAt, _flow.VisualAnalyzedAt ?? "") > 0))
                {
                    SetStatus("Đang phân tích ảnh các bước quan trọng bằng LLM...");
                    AppendOutput("> Phân tích ảnh (LLM)...");
                    FlowData flow = await _analyzer.AnalyzeWithScreenshotsAsync(_flow, _explore);
                    _flow = flow;
                    string skillDir = SkillStore.SaveSkill(flow, _learn);
                    FlowLogger.Shared.Log("hand", "hand.skill.saved", "ok", new Dictionary<string, object>
                    {
                        { "skill_name", flow.SkillName },
                        { "skill_slug", flow.SkillSlug },
                        { "skill_dir", skillDir },
                        { "updated_visual", true }
                    });
                    AppendOutput("⭐ Đã cập nhật kĩ năng \"" + flow.SkillName + "\" (phân tích ảnh) trong " + skillDir);
                    AppendOutput("Phân tích ảnh: " + flow.VisualSummary);
                    foreach (FlowStep s in flow.Steps)
                    {
                        if (!s.VisionNeeded) continue;
                        AppendOutput("  bước " + s.Id + ": nhìn thấy = " + s.VisualDescription +
                                     " | anchor = " + string.Join(", ", s.VisualAnchors ?? new List<string>()) +
                                     " | hint = " + s.TargetHint);
                    }
                    SetStatus("Đã phân tích ảnh xong. Nhập lệnh mới vào textbox rồi bấm Thực hiện lệnh (hoặc Enter).");
                }
                else
                {
                    AppendOutput("Flow đã được phân tích log. Có thể nhập lệnh mới ngay, hoặc bấm Khám phá → Phân tích ảnh để tăng độ chính xác.");
                    SetStatus("Đã phân tích log. Nhập lệnh mới hoặc Khám phá → Phân tích ảnh.");
                }
            }
            catch (Exception ex)
            {
                HandleError("Phân tích", ex);
            }
            finally
            {
                _busy = false;
                UpdateButtons();
            }
        }

        private async void BtnKhamPha_Click(object sender, EventArgs e)
        {
            if (_busy) return;
            if (_flow == null || !_flow.LogAnalyzed)
            {
                MessageBox.Show("Chưa có flow. Hãy Học → Phân tích log trước.", "LearnReplay", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            _busy = true;
            _stopRequested = false;
            UpdateButtons();
            FormWindowState prevState = WindowState;
            try
            {
                AppendOutput("> Khám phá: replay flow + chụp ảnh chỗ cần mắt...");
                SetStatus("Đang Khám phá...");
                WindowState = FormWindowState.Minimized;
                ExploreData explore = await Task.Run(() => _runner.RunExploreAsync(_flow));
                _explore = explore;
                AppendOutput("Khám phá xong: đã chụp " + explore.Shots.Count + " ảnh. Có thể bấm Phân tích để phân tích ảnh (khuyến nghị) hoặc nhập lệnh mới ngay.");
                SetStatus("Khám phá xong — đã chụp " + explore.Shots.Count + " ảnh. Nhập lệnh mới hoặc Phân tích ảnh.");
            }
            catch (OperationCanceledException)
            {
                AppendOutput("Đã dừng Khám phá khẩn cấp (F9).");
                SetStatus("Đã dừng khẩn cấp.");
                FlowLogger.Shared.Log("hand", "hand.stop", "ok", new Dictionary<string, object> { { "reason", "F9" }, { "stage", "explore_ui" } });
            }
            catch (Exception ex)
            {
                HandleError("Khám phá", ex);
            }
            finally
            {
                _busy = false;
                if (prevState != FormWindowState.Minimized)
                    try { WindowState = FormWindowState.Normal; } catch { }
                UpdateButtons();
            }
        }

        private void TxtLenh_KeyDown(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Enter && !e.Shift)
            {
                e.SuppressKeyPress = true;
                if (_btnThucHien.Enabled) _btnThucHien.PerformClick();
            }
        }

        private async void BtnThucHien_Click(object sender, EventArgs e)
        {
            if (_busy) return;
            string command = (_txtLenh.Text ?? "").Trim();
            if (command.Length == 0)
            {
                MessageBox.Show("Nhập lệnh mới vào textbox trước.", "LearnReplay", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (_flow == null || !_flow.LogAnalyzed)
            {
                MessageBox.Show("Chưa có flow. Hãy Học → Phân tích → Khám phá → Phân tích.", "LearnReplay", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (!_llm.IsConfigured)
            {
                MessageBox.Show("Thiếu OPENROUTER_API_KEY / OPENROUTER_VISION_MODEL trong .env", "LearnReplay", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            _busy = true;
            _stopRequested = false;
            UpdateButtons();
            try
            {
                AppendOutput("> Hiểu lệnh mới bằng LLM: " + command);
                SetStatus("Đang phân tích lệnh mới...");
                CommandPlan plan = await _analyzer.InterpretCommandAsync(_flow, command);
                AppendOutput("Hiểu lệnh: " + plan.Summary);
                foreach (var kv in plan.Parameters) AppendOutput("  param " + kv.Key + " = \"" + kv.Value + "\"");
                foreach (var kv in plan.VisionTargets) AppendOutput("  vision step " + kv.Key + " → \"" + kv.Value + "\"");
                if (!plan.Understood)
                {
                    AppendOutput("LLM chưa hiểu hoặc lệnh không khớp flow.");
                    MessageBox.Show("Chưa hiểu lệnh này dựa trên flow hiện tại:\n" + plan.Summary, "LearnReplay", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    SetStatus("Lệnh chưa khớp flow.");
                    return;
                }
                AppendOutput("> Thực hiện lệnh...");
                SetStatus("Đang thực hiện lệnh...");
                WindowState = FormWindowState.Minimized;
                await Task.Run(() => _runner.RunCommandAsync(_flow, plan, command));
                AppendOutput("Đã thực hiện xong lệnh.");
                SetStatus("Đã thực hiện xong lệnh.");
            }
            catch (OperationCanceledException)
            {
                AppendOutput("Đã dừng thực hiện lệnh khẩn cấp (F9).");
                SetStatus("Đã dừng khẩn cấp.");
                FlowLogger.Shared.Log("hand", "hand.stop", "ok", new Dictionary<string, object> { { "reason", "F9" }, { "stage", "command_ui" } });
            }
            catch (Exception ex)
            {
                HandleError("Thực hiện lệnh", ex);
            }
            finally
            {
                _busy = false;
                try { WindowState = FormWindowState.Normal; } catch { }
                UpdateButtons();
            }
        }

        private void HandleError(string stage, Exception ex)
        {
            FlowLogger.Shared.Log("system", "system.ui.error", "error", new Dictionary<string, object>
            {
                { "stage", stage },
                { "message", ex.Message }
            }, null, null, null,
                FlowLogger.MakeError("ui_error", ex.Message, stage, false,
                    new Dictionary<string, object> { { "exception", ex.GetType().FullName }, { "stack", ex.StackTrace } }));
            AppendOutput("LỖI " + stage + ": " + ex.Message);
            SetStatus("Lỗi " + stage + ": " + ex.Message);
            try { MessageBox.Show(ex.Message, "LearnReplay — Lỗi " + stage, MessageBoxButtons.OK, MessageBoxIcon.Error); }
            catch { }
        }
    }
}
