using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Tablay.Wallpapers {
    // Never switch the system wallpaper. Each port owns a unique, borderless
    // player. Only that exact window may be used or closed by this process.
    sealed class Player : IDisposable {
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string type, string caption);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int id);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder title, int size);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window,uint msg,IntPtr wParam,IntPtr lParam);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int w,int h,uint flags);
        [DllImport("user32.dll")] static extern int GetSystemMetrics(int kind);
        [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetWindowStyle(IntPtr window,int index);
        [DllImport("user32.dll", EntryPoint="SetWindowLongPtrW")] static extern IntPtr SetWindowStyle(IntPtr window,int index,IntPtr style);

        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
        readonly string caption="Tablay-"+Guid.NewGuid().ToString("N");
        EngineFrames frames;
        IntPtr window;
        int processId;
        int width, height;
        string install;
        public static string FindEngine(Library library) {
            foreach (var name in new[]{"wallpaper64","wallpaper32"}) {
                foreach (var process in Process.GetProcessesByName(name)) {
                    using (process) try {
                        string file=process.MainModule.FileName;
                        if (library.Engines.Contains(Path.GetDirectoryName(file)) &&
                            String.Equals(Path.GetFileName(file),name+".exe",StringComparison.OrdinalIgnoreCase) &&
                            Library.Regular(file) && FileVersionInfo.GetVersionInfo(file).ProductName=="Wallpaper Engine") return file;
                    } catch { }
                }
            }
            return null;
        }
        bool Owned() {
            if (window==IntPtr.Zero) return false;
            int pid;
            GetWindowThreadProcessId(window,out pid);
            var title=new StringBuilder(96);
            GetWindowText(window,title,title.Capacity);
            if (title.ToString()!=caption || pid==0) return false;
            if (processId!=0) return pid==processId;
            try {
                using (var process=Process.GetProcessById(pid)) {
                    string exe=process.MainModule.FileName;
                    if (!String.Equals(install,Path.GetDirectoryName(exe),StringComparison.OrdinalIgnoreCase) ||
                        !(process.ProcessName=="wallpaper64" || process.ProcessName=="wallpaper32")) return false;
                }
                processId=pid;
                return true;
            } catch { return false; }
        }
        static void CheckSize(int w,int h) {
            // Reject invalid allocations rather than silently reducing their resolution.
            if (w<1 || h<1 || w>16384 || h>16384 || (long)w*h>67108864)
                throw new InvalidOperationException("当前窗口超出原引擎的画面尺寸范围。");
        }
        public void Open(Library library, Project p, int w, int h) {
            if (!p.Ready || (p.Kind!="scene" && p.Kind!="web" && p.Kind!="video" && p.Kind!="application"))
                throw new InvalidOperationException("该项目不能由原引擎直接播放。");
            var engine=FindEngine(library);
            if (engine==null) throw new InvalidOperationException("请先启动 Wallpaper Engine，再重新播放。");
            SetProcessDPIAware();
            if (w==0 && h==0) { w=GetSystemMetrics(0); h=GetSystemMetrics(1); }
            CheckSize(w,h);
            install=Path.GetDirectoryName(engine);
            int x=GetSystemMetrics(76)+GetSystemMetrics(78)+128;
            int y=GetSystemMetrics(77)+GetSystemMetrics(79)+128;
            var args="-control openWallpaper -file \""+p.Config+"\" -playInWindow \""+caption+"\" -width "+w+" -height "+h+" -borderless -x "+x+" -y "+y;
            using (var proc=Process.Start(new ProcessStartInfo {
                FileName=engine, WorkingDirectory=install, Arguments=args, UseShellExecute=false,
                CreateNoWindow=true, WindowStyle=ProcessWindowStyle.Hidden
            })) {
                var timer=Stopwatch.StartNew();
                do {
                    window=FindWindow(null,caption);
                    if (Owned()) break;
                    Thread.Sleep(25);
                } while (timer.ElapsedMilliseconds<9000);
            }
            if (!Owned()) throw new InvalidOperationException("原引擎未能打开此项目。");
            // Exclude only this auxiliary window from Alt+Tab and the taskbar.
            long style=GetWindowStyle(window,-20).ToInt64();
            SetWindowStyle(window,-20,new IntPtr((style & ~0x40000L) | 0x80L | 0x08000000L));
            Resize(w,h);
        }
        public void Resize(int w, int h) {
            if ((w==0 && h==0) || (w==width && h==height)) return;
            CheckSize(w,h);
            if (!Owned()) throw new InvalidOperationException("原引擎播放窗口已关闭。");
            // The CLI can add a DPI-dependent window margin even with -borderless.
            // Size the owned player itself before creating the capture surface.
            if (frames!=null) { frames.Dispose(); frames=null; }
            int x=GetSystemMetrics(76)+GetSystemMetrics(78)+128;
            int y=GetSystemMetrics(77)+GetSystemMetrics(79)+128;
            if (!SetWindowPos(window,IntPtr.Zero,x,y,w,h,0x0004|0x0010|0x0020))
                throw new InvalidOperationException("无法调整原引擎播放窗口。");
            width=w; height=h;
            frames=new EngineFrames(window);
        }
        // Some web and workshop projects publish several empty frames
        // while starting. Keep a bounded wait so a deliberately black
        // design can still open, but never persist the initial blank flash.
        public byte[] First() {
            var timer=Stopwatch.StartNew();
            byte[] last=null;
            do {
                var frame=Next(180);
                if (frame==null) continue;
                last=frame;
                if (frame.Length>(long)width*height/22+4096) return frame;
                using (var input=new MemoryStream(frame,false))
                using (var bmp=new System.Drawing.Bitmap(input)) {
                    int low=765, high=0;
                    for (int y=bmp.Height/20;y<bmp.Height;y+=Math.Max(1,bmp.Height/10))
                        for (int x=bmp.Width/32;x<bmp.Width;x+=Math.Max(1,bmp.Width/16)) {
                            var c=bmp.GetPixel(x,y);
                            int light=c.R+c.G+c.B;
                            low=Math.Min(low,light); high=Math.Max(high,light);
                        }
                    if (high-low>35) return frame;
                }
            } while (timer.ElapsedMilliseconds<(last==null ? 3200 : 1600));
            return last;
        }
        public byte[] Next(int wait) {
            if (!Owned() || frames==null) throw new InvalidOperationException("原引擎播放窗口已关闭。");
            return frames.Next(wait);
        }
        public void Dispose() {
            try { if (frames!=null) { frames.Dispose(); frames=null; } }
            finally {
                if (Owned()) PostMessage(window,0x0010,IntPtr.Zero,IntPtr.Zero);
                window=IntPtr.Zero;
            }
        }
    }
}
