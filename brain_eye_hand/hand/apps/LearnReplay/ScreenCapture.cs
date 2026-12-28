using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;

namespace LearnReplay
{
    public static class ScreenCapture
    {
        public static int PrimaryWidth { get { return NativeMethods.GetSystemMetrics(NativeMethods.SM_CXSCREEN); } }
        public static int PrimaryHeight { get { return NativeMethods.GetSystemMetrics(NativeMethods.SM_CYSCREEN); } }

        /// <summary>Chụp toàn màn hình chính, lưu PNG, trả về path; đồng thời log metadata.</summary>
        public static string CaptureToPng(string path, string reason)
        {
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            int w = PrimaryWidth, h = PrimaryHeight;
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using (var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.CopyFromScreen(0, 0, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
                }
                bmp.Save(path, ImageFormat.Png);
            }
            long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
            LogScreenshot(path, w, h, ms, reason);
            return path;
        }

        /// <summary>Chụp một vùng màn hình (vd cửa sổ chi tiết) ra PNG; log metadata.</summary>
        public static string CaptureRegionToPng(string path, int left, int top, int width, int height, string reason)
        {
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (width <= 0 || height <= 0) throw new InvalidOperationException("CaptureRegionToPng vùng rỗng: " + width + "x" + height);
            int sw = PrimaryWidth, sh = PrimaryHeight;
            if (left < 0) left = 0;
            if (top < 0) top = 0;
            if (left + width > sw) width = Math.Max(1, sw - left);
            if (top + height > sh) height = Math.Max(1, sh - top);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using (var bmp = new Bitmap(width, height, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.CopyFromScreen(left, top, 0, 0, new Size(width, height), CopyPixelOperation.SourceCopy);
                }
                bmp.Save(path, ImageFormat.Png);
            }
            long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
            LogScreenshot(path, width, height, ms, reason);
            return path;
        }

        public static void LogScreenshot(string path, int w, int h, long ms, string reason)
        {
            FileInfo fi = new FileInfo(path);
            FlowLogger.Shared.Log("hand", "hand.screenshot", "ok", new Dictionary<string, object>
            {
                { "path", path },
                { "screen_width", w },
                { "screen_height", h },
                { "size_bytes", fi.Exists ? fi.Length : 0 },
                { "reason", reason },
                { "method", "CopyFromScreen" }
            }, null, null, ms);
        }

        /// <summary>Resize ảnh sang JPEG (tối đa maxWidth) cho LLM, trả bytes + kích thước ảnh đã gửi.</summary>
        public static byte[] MakeJpegForLlm(string imagePath, int maxWidth, out int outW, out int outH)
        {
            using (var src = new Bitmap(imagePath))
            {
                double scale = src.Width > maxWidth ? (double)maxWidth / src.Width : 1.0;
                int w = Math.Max(1, (int)Math.Round(src.Width * scale));
                int h = Math.Max(1, (int)Math.Round(src.Height * scale));
                outW = w; outH = h;
                using (var dst = new Bitmap(w, h, PixelFormat.Format24bppRgb))
                {
                    using (var g = Graphics.FromImage(dst))
                    {
                        g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                        g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.HighQuality;
                        g.DrawImage(src, 0, 0, w, h);
                    }
                    using (var ms = new MemoryStream())
                    {
                        ImageCodecInfo jpeg = ImageCodecInfo.GetImageEncoders()[1];
                        var enc = new EncoderParameters(1);
                        enc.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L);
                        try
                        {
                            dst.Save(ms, jpeg, enc);
                        }
                        catch
                        {
                            dst.Save(ms, ImageFormat.Jpeg);
                        }
                        return ms.ToArray();
                    }
                }
            }
        }

        public static Bitmap LoadCopy(string path)
        {
            using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            using (var img = Image.FromStream(fs))
            {
                return new Bitmap(img);
            }
        }
    }
}
