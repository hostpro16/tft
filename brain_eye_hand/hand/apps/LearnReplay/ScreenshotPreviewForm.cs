using System;
using System.Drawing;
using System.Windows.Forms;

namespace LearnReplay
{
    /// <summary>Cửa sổ nhỏ nổi, không cướp focus, tự đóng sau ~1.5s để cho user xem ảnh vừa chụp.</summary>
    public class ScreenshotPreviewForm : Form
    {
        private static ScreenshotPreviewForm _current;
        private PictureBox _pic;
        private Label _lbl;
        private Bitmap _image;
        private Timer _timer;

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE
                cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW
                cp.ExStyle |= 0x00000020; // WS_EX_TRANSPARENT — click xuyên qua, không chặn replay
                return cp;
            }
        }

        public static void CloseCurrent()
        {
            try
            {
                if (_current != null && !_current.IsDisposed)
                {
                    _current.Close();
                }
            }
            catch { }
            _current = null;
        }

        public static void ShowPreview(Form owner, string imagePath, string caption)
        {
            try
            {
                CloseCurrent();
                var form = new ScreenshotPreviewForm();
                form.Build(imagePath, caption);
                // Không dùng owner vì main form bị minimize khi replay; vẫn TopMost + no-activate + click-through
                form.Show();
                _current = form;
            }
            catch { }
        }

        private void Build(string imagePath, string caption)
        {
            Text = "Ảnh vừa chụp";
            FormBorderStyle = FormBorderStyle.FixedSingle;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            ClientSize = new Size(460, 300);
            BackColor = Color.Black;

            _lbl = new Label
            {
                Dock = DockStyle.Top,
                Height = 28,
                ForeColor = Color.White,
                BackColor = Color.FromArgb(30, 30, 30),
                TextAlign = ContentAlignment.MiddleLeft,
                Padding = new Padding(6, 0, 6, 0),
                Text = caption ?? "Ảnh đã chụp"
            };
            _pic = new PictureBox
            {
                Dock = DockStyle.Fill,
                SizeMode = PictureBoxSizeMode.Zoom,
                BackColor = Color.Black
            };
            Controls.Add(_pic);
            Controls.Add(_lbl);

            try
            {
                _image = ScreenCapture.LoadCopy(imagePath);
                _pic.Image = _image;
            }
            catch { }

            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            Location = new Point(Math.Max(area.Left, area.Right - Width - 16), area.Top + 16);

            _timer = new Timer { Interval = 1500 };
            _timer.Tick += (s, e) => { _timer.Stop(); Close(); };
            Shown += (s, e) => _timer.Start();
            FormClosed += (s, e) =>
            {
                if (_timer != null) _timer.Dispose();
                if (_image != null) { _pic.Image = null; _image.Dispose(); _image = null; }
            };
        }
    }
}
