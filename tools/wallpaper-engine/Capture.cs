using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Threading;
using Windows.Foundation;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;

namespace Tablay.Wallpapers {
    // The caller supplies only the handle of its own named Wallpaper Engine
    // pop-out. No monitor, desktop capture or screen coordinates are read.
    sealed class EngineFrames : IDisposable {
        [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"),
            InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface ICaptureInterop {
            [PreserveSig] int CreateForWindow(IntPtr window, ref Guid iid, out IntPtr item);
        }
        [DllImport("d3d11.dll")] static extern int D3D11CreateDevice(IntPtr adapter, int driver, IntPtr software,
            uint flags, IntPtr levels, uint count, uint version, out IntPtr device, out uint level, out IntPtr context);
        [DllImport("d3d11.dll")] static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, out IntPtr device);

        static IDirect3DDevice MakeDevice() {
            IntPtr raw = IntPtr.Zero, context = IntPtr.Zero, dxgi = IntPtr.Zero, device = IntPtr.Zero;
            try {
                uint level;
                // D3D_DRIVER_TYPE_HARDWARE, BGRA support, D3D11_SDK_VERSION
                Marshal.ThrowExceptionForHR(D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 32, IntPtr.Zero, 0, 7, out raw, out level, out context));
                var iid = new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C");
                Marshal.ThrowExceptionForHR(Marshal.QueryInterface(raw, ref iid, out dxgi));
                Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgi, out device));
                return (IDirect3DDevice)Marshal.GetObjectForIUnknown(device);
            } finally {
                foreach (IntPtr p in new[] { device, dxgi, context, raw })
                    if (p != IntPtr.Zero) Marshal.Release(p);
            }
        }

        readonly IDirect3DDevice device;
        readonly Direct3D11CaptureFramePool pool;
        readonly GraphicsCaptureSession session;
        readonly GraphicsCaptureItem item;
        public EngineFrames(IntPtr window) {
            if (window == IntPtr.Zero || !GraphicsCaptureSession.IsSupported())
                throw new InvalidOperationException("此电脑暂不支持实时场景渲染。");
            var factory = (ICaptureInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
            var iid = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
            IntPtr raw;
            Marshal.ThrowExceptionForHR(factory.CreateForWindow(window, ref iid, out raw));
            try { item = (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(raw); }
            finally { Marshal.Release(raw); }
            try {
                device = MakeDevice();
                pool = Direct3D11CaptureFramePool.CreateFreeThreaded(device, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, item.Size);
                session = pool.CreateCaptureSession(item);
                try { session.IsCursorCaptureEnabled = false; } catch (Exception) { }
                session.StartCapture();
            } catch { Dispose(); throw; }
        }

        // Use the system WinMetadata directly. This also works on computers
        // without the Windows SDK or any development tools installed.
        static T Finish<T>(IAsyncOperation<T> op) {
            using (var done = new ManualResetEventSlim()) {
                op.Completed = (x, status) => done.Set();
                done.Wait();
                return op.GetResults();
            }
        }
        static void Finish(IAsyncAction op) {
            using (var done = new ManualResetEventSlim()) {
                op.Completed = (x, status) => done.Set();
                done.Wait();
                op.GetResults();
            }
        }
        public byte[] Next(int waitMs) {
            var timer = System.Diagnostics.Stopwatch.StartNew();
            do {
                using (var frame = pool.TryGetNextFrame()) {
                    if (frame != null) {
                        using (var bitmap = Finish(SoftwareBitmap.CreateCopyFromSurfaceAsync(frame.Surface, BitmapAlphaMode.Ignore)))
                        {
                            // Retain the capture surface's native dimensions and full colour resolution.
                            using (var stream = new InMemoryRandomAccessStream()) {
                                var options=new BitmapPropertySet();
                                options.Add("ImageQuality",new BitmapTypedValue(1.0f,PropertyType.Single));
                                options.Add("JpegYCrCbSubsampling",new BitmapTypedValue((byte)JpegSubsamplingMode.Y4Cb4Cr4,PropertyType.UInt8));
                                var enc=Finish(BitmapEncoder.CreateAsync(BitmapEncoder.JpegEncoderId,stream,options));
                                enc.SetSoftwareBitmap(bitmap);
                                Finish(enc.FlushAsync());
                                using (var reader=new DataReader(stream.GetInputStreamAt(0))) {
                                    var bytes=new byte[checked((int)stream.Size)];
                                    Finish<uint>(reader.LoadAsync((uint)bytes.Length));
                                    reader.ReadBytes(bytes);
                                    return bytes;
                                }
                            }
                        }
                    }
                }
                Thread.Sleep(5);
            } while (timer.ElapsedMilliseconds < waitMs);
            return null;
        }

        public void Dispose() {
            if (session != null) session.Dispose();
            if (pool != null) pool.Dispose();
            if (device != null) device.Dispose();
        }
    }
}
