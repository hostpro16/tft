using System;
using System.Net;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace LearnReplay
{
    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [STAThread]
        private static void Main()
        {
            try
            {
                // DPI awareness PerMonitorV2 (fallback SetProcessDPIAware) trước khi tạo cửa sổ
                try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
                catch { SetProcessDPIAware(); }

                try
                {
                    ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
                }
                catch { }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainForm());
            }
            catch (Exception ex)
            {
                try
                {
                    FlowLogger.Shared.Log("system", "system.fatal", "error", null, null, null, null,
                        FlowLogger.MakeError("fatal", ex.Message, "Program.Main", false,
                            new System.Collections.Generic.Dictionary<string, object> { { "exception", ex.GetType().FullName }, { "stack", ex.StackTrace } }));
                }
                catch { }
                MessageBox.Show("Lỗi khởi động LearnReplay:\r\n" + ex.Message, "LearnReplay", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
