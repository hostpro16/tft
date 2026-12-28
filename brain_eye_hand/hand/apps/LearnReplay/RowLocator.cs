using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace LearnReplay
{
    /// <summary>
    /// TASK-01-ONLY: hiện chỉ phù hợp Task #01 (KIEM_KE_CUOI_NAM.exe — WinForms DataGridView theme sáng,
    /// sau Enter tìm mã hàng app tự select dòng và tô highlight xanh #0078D7). Task #02+ cần locator
    /// strategy riêng (UIA/OCR/template/anchor/vision ROI…); xem TASKS.md.
    /// Nhận diện dòng đang được app chọn (highlight xanh) để double-click đúng dòng thay vì tin toạ độ LLM.
    /// </summary>
    public static class RowLocator
    {
        /// <summary>Màu highlight chọn dòng mặc định Windows (#0078D7) — r<=70, g 80..180, b>=170, b-r>=100.</summary>
        public static bool IsSelectionHighlight(byte r, byte g, byte b)
        {
            return r <= 70 && g >= 80 && g <= 180 && b >= 170 && (b - r) >= 100;
        }

        /// <summary>Tìm dải dòng highlight xanh rộng >= 30% vùng tìm kiếm; trả rect dòng trong toạ độ bitmap gốc.</summary>
        public static bool TryFindSelectedRow(Bitmap bitmap, Rectangle searchRect, out Rectangle rowRect)
        {
            rowRect = Rectangle.Empty;
            if (bitmap == null) return false;
            Rectangle bounds = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
            Rectangle rect = Rectangle.Intersect(searchRect, bounds);
            if (rect.Width < 20 || rect.Height < 8) return false;

            using (Bitmap bmp = bitmap.Clone(rect, PixelFormat.Format24bppRgb))
            {
                int w = bmp.Width, h = bmp.Height;
                int minBluePerRow = Math.Max(10, (int)(w * 0.30));
                BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                try
                {
                    int stride = data.Stride;
                    byte[] bytes = new byte[stride * h];
                    Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);

                    int curStart = -1;
                    int curMinX = int.MaxValue, curMaxX = -1;
                    int bestStart = -1, bestEnd = -1, bestHeight = 0;
                    int bestMinX = 0, bestMaxX = 0;

                    for (int y = 0; y <= h; y++)
                    {
                        int blueCount = 0;
                        int rowMinX = int.MaxValue, rowMaxX = -1;
                        if (y < h)
                        {
                            int rowOff = y * stride;
                            for (int x = 0; x < w; x++)
                            {
                                int o = rowOff + x * 3;
                                byte b = bytes[o];
                                byte g = bytes[o + 1];
                                byte r = bytes[o + 2];
                                if (!IsSelectionHighlight(r, g, b)) continue;
                                blueCount++;
                                if (x < rowMinX) rowMinX = x;
                                if (x > rowMaxX) rowMaxX = x;
                            }
                        }
                        if (y < h && blueCount >= minBluePerRow)
                        {
                            if (curStart < 0)
                            {
                                curStart = y;
                                curMinX = rowMinX;
                                curMaxX = rowMaxX;
                            }
                            else
                            {
                                if (rowMinX < curMinX) curMinX = rowMinX;
                                if (rowMaxX > curMaxX) curMaxX = rowMaxX;
                            }
                        }
                        else if (curStart >= 0)
                        {
                            int height = y - curStart;
                            if (height > bestHeight)
                            {
                                bestHeight = height;
                                bestStart = curStart;
                                bestEnd = y - 1;
                                bestMinX = curMinX;
                                bestMaxX = curMaxX;
                            }
                            curStart = -1;
                        }
                    }

                    if (bestStart < 0 || bestHeight < 6 || bestMaxX < bestMinX) return false;
                    rowRect = new Rectangle(rect.Left + bestMinX, rect.Top + bestStart, bestMaxX - bestMinX + 1, bestHeight);
                    return true;
                }
                finally
                {
                    bmp.UnlockBits(data);
                }
            }
        }
    }
}
