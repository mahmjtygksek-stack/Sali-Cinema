using System;
using System.Drawing;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace SaliCinema.NativeVideoHost
{
    internal sealed class VideoHostForm : Form
    {
        private const int GwlHwndParent = -8;
        private const int WsExToolWindow = 0x00000080;
        private const int WsExNoActivate = 0x08000000;
        private const uint SwpNoMove = 0x0002;
        private const uint SwpNoSize = 0x0001;
        private const uint SwpNoZOrder = 0x0004;
        private const uint SwpNoActivate = 0x0010;
        private const uint SwpNoOwnerZOrder = 0x0200;
        private const uint SwpShowWindow = 0x0040;
        private const uint SwpHideWindow = 0x0080;
        private const uint MonitorDefaultToNearest = 0x00000002;
        private const uint GaRootOwner = 3;
        private const uint GwOwner = 4;
        private const uint GwHwndPrevious = 3;
        private const uint GwHwndNext = 2;
        private const int DiagnosticLimit = 64;
        private readonly IntPtr ownerHandle;
        private IntPtr overlayHandle = IntPtr.Zero;
        private string lastDiagnosticState = "";
        private bool overlayDiagnosticPending;
        private bool diagnosticFailureActive;
        private int diagnosticCount;

        [StructLayout(LayoutKind.Sequential)]
        private struct NativeRectangle
        {
            internal int Left;
            internal int Top;
            internal int Right;
            internal int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MonitorInformation
        {
            internal int Size;
            internal NativeRectangle Monitor;
            internal NativeRectangle WorkArea;
            internal uint Flags;
        }

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
        private static extern IntPtr SetWindowLongPtr64(IntPtr windowHandle, int index, IntPtr value);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
        private static extern int SetWindowLong32(IntPtr windowHandle, int index, int value);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr windowHandle);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr windowHandle);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr windowHandle);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern IntPtr GetAncestor(IntPtr windowHandle, uint flags);

        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr windowHandle, uint command);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr windowHandle, out NativeRectangle rectangle);

        [DllImport("user32.dll")]
        private static extern IntPtr MonitorFromWindow(IntPtr windowHandle, uint flags);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        private static extern bool GetMonitorInfo(
            IntPtr monitorHandle,
            ref MonitorInformation monitorInformation
        );

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetWindowPos(
            IntPtr windowHandle,
            IntPtr insertAfter,
            int x,
            int y,
            int width,
            int height,
            uint flags
        );

        internal VideoHostForm(Rectangle bounds, IntPtr owner)
        {
            ownerHandle = owner;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = Color.Black;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Bounds = ResolveOwnerMonitorBounds(bounds);
            MaximizeBox = false;
            MinimizeBox = false;
            ControlBox = false;
            Text = "Sali Cinema Native Video Surface";
        }

        private Rectangle ResolveOwnerMonitorBounds(Rectangle fallback)
        {
            if (ownerHandle == IntPtr.Zero || !IsWindow(ownerHandle)) return fallback;
            IntPtr monitorHandle = MonitorFromWindow(ownerHandle, MonitorDefaultToNearest);
            if (monitorHandle == IntPtr.Zero) return fallback;

            MonitorInformation information = new MonitorInformation();
            information.Size = Marshal.SizeOf(typeof(MonitorInformation));
            if (!GetMonitorInfo(monitorHandle, ref information)) return fallback;
            int width = information.Monitor.Right - information.Monitor.Left;
            int height = information.Monitor.Bottom - information.Monitor.Top;
            if (width < 64 || height < 64) return fallback;
            return new Rectangle(
                information.Monitor.Left,
                information.Monitor.Top,
                width,
                height
            );
        }

        private Rectangle ResolvePlaybackBounds()
        {
            Rectangle targetBounds = ResolveOwnerMonitorBounds(Bounds);
            NativeRectangle overlayRectangle;
            if (
                overlayHandle != IntPtr.Zero
                && IsWindow(overlayHandle)
                && GetWindowRect(overlayHandle, out overlayRectangle)
            )
            {
                int width = overlayRectangle.Right - overlayRectangle.Left;
                int height = overlayRectangle.Bottom - overlayRectangle.Top;
                if (width >= 64 && height >= 64)
                {
                    targetBounds = new Rectangle(overlayRectangle.Left, overlayRectangle.Top, width, height);
                }
            }
            return targetBounds;
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams parameters = base.CreateParams;
                parameters.ExStyle |= WsExToolWindow | WsExNoActivate;
                return parameters;
            }
        }

        protected override void CreateHandle()
        {
            // Form.CreateHandle can replace the owner with its hidden taskbar
            // window after OnHandleCreated. Assign the native owner last.
            base.CreateHandle();
            if (ownerHandle != IntPtr.Zero)
            {
                if (IntPtr.Size == 8)
                {
                    SetWindowLongPtr64(Handle, GwlHwndParent, ownerHandle);
                }
                else
                {
                    SetWindowLong32(Handle, GwlHwndParent, ownerHandle.ToInt32());
                }
                if (GetWindow(Handle, GwOwner) != ownerHandle)
                {
                    throw new InvalidOperationException("Native video host owner assignment failed.");
                }
            }

            Console.Out.WriteLine(
                "HWND=" + unchecked((ulong)Handle.ToInt64()).ToString(CultureInfo.InvariantCulture)
            );
            Console.Out.Flush();
        }

        protected override void OnShown(EventArgs eventArgs)
        {
            base.OnShown(eventArgs);
            MaintainLayerOrder();
        }

        internal void SetOverlayHandle(IntPtr handle)
        {
            overlayHandle = handle;
            overlayDiagnosticPending = true;
            MaintainLayerOrder();
        }

        private static string FormatHandle(IntPtr handle)
        {
            return unchecked((ulong)handle.ToInt64()).ToString(CultureInfo.InvariantCulture);
        }

        private string DescribeWindow(IntPtr handle)
        {
            bool valid = handle != IntPtr.Zero && IsWindow(handle);
            NativeRectangle rectangle;
            string bounds = valid && GetWindowRect(handle, out rectangle)
                ? string.Format(CultureInfo.InvariantCulture, "{0},{1},{2},{3}",
                    rectangle.Left, rectangle.Top, rectangle.Right - rectangle.Left, rectangle.Bottom - rectangle.Top)
                : "unknown";
            return "hwnd=" + FormatHandle(handle)
                + ",valid=" + valid
                + ",visible=" + (valid && IsWindowVisible(handle))
                + ",iconic=" + (valid && IsIconic(handle))
                + ",bounds=" + bounds
                + ",owner=" + FormatHandle(valid ? GetWindow(handle, GwOwner) : IntPtr.Zero)
                + ",previous=" + FormatHandle(valid ? GetWindow(handle, GwHwndPrevious) : IntPtr.Zero)
                + ",next=" + FormatHandle(valid ? GetWindow(handle, GwHwndNext) : IntPtr.Zero);
        }

        private void ReportWindowState(string hostBefore, uint flags, bool positioned, int error)
        {
            bool receivedOverlay = overlayDiagnosticPending;
            overlayDiagnosticPending = false;
            if (!receivedOverlay && positioned && !diagnosticFailureActive) return;
            bool unhealthy = !positioned || GetWindow(Handle, GwOwner) != ownerHandle;
            if (!receivedOverlay && !unhealthy && !diagnosticFailureActive) return;
            diagnosticFailureActive = unhealthy;
            IntPtr foregroundHandle = GetForegroundWindow();
            IntPtr foregroundRoot = foregroundHandle != IntPtr.Zero
                ? GetAncestor(foregroundHandle, GaRootOwner)
                : IntPtr.Zero;
            string state = "owner={" + DescribeWindow(ownerHandle)
                + "} overlay={" + DescribeWindow(overlayHandle)
                + "} host-after={" + DescribeWindow(Handle)
                + "} foreground=" + FormatHandle(foregroundHandle)
                + " foreground-root=" + FormatHandle(foregroundRoot)
                + " foreground-playback=" + (foregroundHandle != IntPtr.Zero && (
                    foregroundHandle == ownerHandle || foregroundHandle == overlayHandle
                    || foregroundRoot == ownerHandle || foregroundRoot == overlayHandle))
                + " flags=" + flags.ToString("X", CultureInfo.InvariantCulture)
                + " positioned=" + positioned
                + " error=" + error.ToString(CultureInfo.InvariantCulture);
            if (!receivedOverlay && state == lastDiagnosticState) return;
            lastDiagnosticState = state;
            if (diagnosticCount >= DiagnosticLimit) return;
            diagnosticCount++;
            Console.Error.WriteLine("native-host stage=" + (receivedOverlay ? "overlay-received" : unhealthy ? "failure" : "recovery")
                + " utc=" + DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture)
                + " host-before={" + hostBefore + "} " + state);
            Console.Error.Flush();
        }

        internal void MaintainLayerOrder()
        {
            if (!IsHandleCreated || IsDisposed) return;
            string hostBefore = overlayDiagnosticPending || diagnosticFailureActive
                ? DescribeWindow(Handle)
                : "not-collected";
            bool playbackVisible = (
                ownerHandle != IntPtr.Zero
                && IsWindow(ownerHandle)
                && IsWindowVisible(ownerHandle)
                && !IsIconic(ownerHandle)
                && overlayHandle != IntPtr.Zero
                && IsWindow(overlayHandle)
                && IsWindowVisible(overlayHandle)
            );
            if (!playbackVisible)
            {
                uint hiddenFlags = SwpNoMove | SwpNoSize | SwpNoZOrder | SwpNoActivate | SwpNoOwnerZOrder | SwpHideWindow;
                bool hidden = SetWindowPos(
                    Handle,
                    IntPtr.Zero,
                    0,
                    0,
                    0,
                    0,
                    hiddenFlags
                );
                int hideError = hidden ? 0 : Marshal.GetLastWin32Error();
                ReportWindowState(hostBefore, hiddenFlags, hidden, hideError);
                return;
            }

            Rectangle targetBounds = ResolvePlaybackBounds();
            IntPtr foregroundHandle = GetForegroundWindow();
            IntPtr foregroundRoot = foregroundHandle != IntPtr.Zero
                ? GetAncestor(foregroundHandle, GaRootOwner)
                : IntPtr.Zero;
            bool playbackForeground = (
                foregroundHandle != IntPtr.Zero
                && (foregroundHandle == ownerHandle || foregroundHandle == overlayHandle
                    || foregroundRoot == ownerHandle || foregroundRoot == overlayHandle)
            );
            uint flags = SwpNoActivate | SwpNoOwnerZOrder;
            if (!playbackForeground) flags |= SwpNoZOrder;
            if (!IsWindowVisible(Handle)) flags |= SwpShowWindow;
            if (Bounds == targetBounds) flags |= SwpNoMove | SwpNoSize;
            bool positioned = SetWindowPos(
                Handle,
                playbackForeground ? overlayHandle : IntPtr.Zero,
                targetBounds.X,
                targetBounds.Y,
                targetBounds.Width,
                targetBounds.Height,
                flags
            );
            int positionError = positioned ? 0 : Marshal.GetLastWin32Error();
            ReportWindowState(hostBefore, flags, positioned, positionError);
        }
    }

    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr windowHandle);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        private static int Main(string[] arguments)
        {
            try
            {
                if (arguments.Length < 5)
                {
                    return 10;
                }

                long ownerValue = long.Parse(arguments[0], CultureInfo.InvariantCulture);
                int x = int.Parse(arguments[1], CultureInfo.InvariantCulture);
                int y = int.Parse(arguments[2], CultureInfo.InvariantCulture);
                int width = Math.Max(64, int.Parse(arguments[3], CultureInfo.InvariantCulture));
                int height = Math.Max(64, int.Parse(arguments[4], CultureInfo.InvariantCulture));
                IntPtr ownerHandle = new IntPtr(ownerValue);

                SetProcessDPIAware();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                using (VideoHostForm form = new VideoHostForm(
                    new Rectangle(x, y, width, height),
                    ownerHandle
                ))
                {
                    System.Windows.Forms.Timer ownerTimer = new System.Windows.Forms.Timer();
                    ownerTimer.Interval = 100;
                    ownerTimer.Tick += delegate
                    {
                        if (ownerHandle != IntPtr.Zero && !IsWindow(ownerHandle))
                        {
                            form.Close();
                        }
                        else
                        {
                            form.MaintainLayerOrder();
                        }
                    };
                    ownerTimer.Start();

                    Thread inputThread = new Thread(delegate()
                    {
                        try
                        {
                            string line;
                            while ((line = Console.In.ReadLine()) != null)
                            {
                                string cleanLine = line.Trim();
                                if (string.Equals(cleanLine, "close", StringComparison.OrdinalIgnoreCase))
                                {
                                    if (!form.IsDisposed && form.IsHandleCreated)
                                    {
                                        form.BeginInvoke((MethodInvoker)delegate { form.Close(); });
                                    }
                                    break;
                                }
                                if (cleanLine.StartsWith("overlay ", StringComparison.OrdinalIgnoreCase))
                                {
                                    long overlayValue;
                                    if (
                                        long.TryParse(
                                            cleanLine.Substring(8).Trim(),
                                            NumberStyles.Integer,
                                            CultureInfo.InvariantCulture,
                                            out overlayValue
                                        )
                                        && !form.IsDisposed
                                        && form.IsHandleCreated
                                    )
                                    {
                                        IntPtr parsedOverlay = new IntPtr(overlayValue);
                                        form.BeginInvoke((MethodInvoker)delegate
                                        {
                                            form.SetOverlayHandle(parsedOverlay);
                                        });
                                    }
                                }
                            }
                        }
                        catch
                        {
                            // Parent process termination also closes the owned window.
                        }
                    });
                    inputThread.IsBackground = true;
                    inputThread.Start();

                    Application.Run(form);
                    ownerTimer.Stop();
                    ownerTimer.Dispose();
                }

                return 0;
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine(exception);
                return 1;
            }
        }
    }
}
