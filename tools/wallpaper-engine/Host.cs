using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace Tablay.Wallpapers {
    sealed class Host : IDisposable {
        // Requests are tiny (operation, ID and page or offset). Responses
        // must stay below the browser's one MiB native messaging limit.
        const int PageSize=250, ChunkSize=480*1024;
        readonly Library library=new Library();
        Project[] list;
        Player player;
        FileStream input;
        string inputId;
        VideoSource movie;
        readonly Stream output=Console.OpenStandardOutput();
        readonly Stream stdin=Console.OpenStandardInput();
        readonly Encoding utf8=new UTF8Encoding(false,true);

        static string Text(Dictionary<string,object> data,string key) {
            object value;
            return data.TryGetValue(key,out value) ? value as string : null;
        }
        static int Number(Dictionary<string,object> data, string key) {
            object value;
            if (!data.TryGetValue(key,out value)) return 0;
            if (!(value is int) || (int)value<0) throw new InvalidDataException();
            return (int)value;
        }
        void Scan() {
            library.Scan();
            list=library.Projects.Values.OrderBy(p=>p.Id).ToArray();
        }
        void Stop() {
            if (player!=null) { player.Dispose(); player=null; }
            if (input!=null) { input.Dispose(); input=null; inputId=null; movie=null; }
        }
        static T Prompt<T>(Func<T> action) {
            T result=default(T);
            Exception failure=null;
            Thread thread=new Thread(delegate() { try { result=action(); } catch (Exception e) { failure=e; } });
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start(); thread.Join();
            if (failure!=null) throw failure;
            return result;
        }
        object ExportVideo(Project p) {
            var clip=VideoSource.Find(p);
            if (clip==null) throw new InvalidDataException();
            string extension=Path.GetExtension(clip.Name).ToLowerInvariant();
            string target=Prompt(delegate {
                using (var box=new SaveFileDialog {
                    FileName=clip.Name, Filter="视频|*"+extension, Title="Tablay · 另存视频",
                    OverwritePrompt=false,
                    AddExtension=true, DefaultExt=extension.TrimStart('.'), RestoreDirectory=true
                }) { return box.ShowDialog()==DialogResult.OK?box.FileName:null; }
            });
            if (target==null) return new {saved=false};
            if (File.Exists(target) || !String.Equals(Path.GetExtension(target),extension,StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("请保留原扩展名，并另选一个未使用的文件名。");
            library.Get(p.Id);
            clip.Save(target);
            return new {saved=true};
        }
        static void ConfirmApp(Project p) {
            if (p.Kind!="application" || !p.Ready) throw new InvalidDataException();
            var confirm=Prompt(delegate {
                return MessageBox.Show("该壁纸包含本地应用程序，请仅在信任作者时继续。\n\n"+p.Entry+
                    "\n\n允许 Wallpaper Engine 本次打开它吗？", "Tablay · 应用壁纸",MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
            });
            if (!confirm) throw new InvalidOperationException("已取消打开应用壁纸。");
        }
        object Process(Dictionary<string,object> request) {
            string op=Text(request,"op"),id=Text(request,"id");
            if (op=="stop") { Stop(); return new {stopped=true}; }
            if (op=="frame") {
                if (player==null) throw new InvalidOperationException("当前没有播放项目。");
                player.Resize(Number(request,"width"), Number(request,"height"));
                return player.Next(180);
            }
            if (op=="scan" || list==null) Scan();
            if (op=="scan" || op=="page") {
                int first=Number(request,"offset");
                return new { total=list.Length, skipped=library.Skipped, running=Player.FindEngine(library)!=null,
                    items=list.Skip(first).Take(PageSize).Select(item=>item.Info()).ToArray() };
            }
            if (op=="stream") {
                if (movie==null || input==null || id!=inputId) {
                    Stop();
                    movie=VideoSource.Find(library.Get(id));
                    if (movie==null || movie.Mime.Length==0) throw new InvalidDataException();
                    input=movie.Open(); inputId=id;
                }
                long offset;
                if (!Int64.TryParse(Text(request,"offset"),out offset) || offset<0 || offset>=movie.Size) throw new InvalidDataException();
                input.Position=movie.Start+offset;
                int n=Math.Min(Number(request,"length"),ChunkSize);
                if (n<1) throw new InvalidDataException();
                var buffer=new byte[(int)Math.Min(movie.Size-offset,n)];
                int got=input.Read(buffer,0,buffer.Length);
                if (got<=0) throw new EndOfStreamException();
                return Convert.ToBase64String(buffer,0,got);
            }
            if (op=="read" || op=="cover" || op=="scene") {
                if (movie!=null || input==null || op+":"+id!=inputId) {
                    Stop();
                    Project media=library.Get(id);
                    bool cover=op=="cover";
                    if (cover ? media.Cover==null : op=="scene" ? !media.ScenePackage :
                        !media.Ready || (media.Kind!="video" && media.Kind!="image"))
                        throw new InvalidDataException();
                    input=File.OpenRead(cover ? media.Cover : media.Entry); inputId=op+":"+id;
                    if (input.Length>Int32.MaxValue || (op=="scene" && input.Length>128L*1024*1024) ||
                        (!cover && media.Kind=="video" && input.Length>300L*1024*1024)) {
                        Stop(); throw new InvalidOperationException("文件较大，请使用原引擎播放。");
                    }
                }
                int offset=Number(request,"offset");
                if (offset!=input.Position) throw new InvalidDataException();
                var buffer=new byte[ChunkSize];
                int len=input.Read(buffer,0,buffer.Length);
                var part=new {name=Path.GetFileName(input.Name),total=input.Length, data=Convert.ToBase64String(buffer,0,len)};
                if (input.Position==input.Length) Stop();
                return part;
            }
            var p=library.Get(id);
            if (op=="thumb") return Library.Thumbnail(p);
            if (op=="export") return ExportVideo(p);
            if (op!="play" && op!="app") throw new InvalidDataException();
            if (op=="app") { ConfirmApp(p); p=library.Get(id); }
            else if (p.Kind=="application") throw new InvalidOperationException("应用项目需单独确认。");
            Stop();
            try {
                player=new Player();
                player.Open(library,p,Number(request,"width"),Number(request,"height"));
                var first=player.First();
                if (first==null) throw new InvalidOperationException("原引擎暂未提供画面。");
                return first;
            } catch { Stop(); throw; }
        }
        byte[] Read(int length) {
            byte[] bytes=new byte[length];
            for (int offset=0;offset<length;) {
                int n=stdin.Read(bytes,offset,length-offset);
                if (n<=0) return null;
                offset+=n;
            }
            return bytes;
        }
        void Send(string message) {
            var bytes=utf8.GetBytes(message);
            if (bytes.Length>1024*1024) throw new InvalidDataException();
            output.Write(BitConverter.GetBytes(bytes.Length),0,4);
            output.Write(bytes,0,bytes.Length);
            output.Flush();
        }
        // Native messages are limited to 1 MiB including the JSON envelope.
        // A multiple of 3 keeps the base64 stream joinable without padding.
        void SendFrame(int seq, byte[] pixels) {
            const int block=720*1024;
            for (int offset=0;offset<pixels.Length;offset+=block) {
                int n=Math.Min(block,pixels.Length-offset);
                string more=offset+n<pixels.Length?",\"more\":true":"";
                Send("{\"seq\":"+seq+more+",\"value\":\""+Convert.ToBase64String(pixels,offset,n)+"\"}");
            }
        }
        public void Run() {
            while (true) {
                var header=Read(4);
                if (header==null) return;
                int length=BitConverter.ToInt32(header,0);
                if (length<2 || length>8192) return;
                var data=Read(length);
                if (data==null) return;
                int seq=0;
                try {
                    var request=Library.Json.Deserialize<Dictionary<string,object>>(utf8.GetString(data));
                    seq=Number(request,"seq");
                    var value=Process(request);
                    // JPEG frames are pure base64. Avoid the serializer's regex
                    // pass over hundreds of kilobytes per displayed frame.
                    if (value is byte[]) SendFrame(seq,(byte[])value);
                    else if (value is string) Send("{\"seq\":"+seq+",\"value\":\""+(string)value+"\"}");
                    else Send(Library.Json.Serialize(new {seq=seq,value=value}));
                } catch (Exception ex) {
                    string error=ex is InvalidOperationException?ex.Message:
                        ex is UnauthorizedAccessException ? "无权读取该项目。" : "无法读取项目，请重新扫描或检查原引擎。";
                    Send(Library.Json.Serialize(new {seq=seq,error=error}));
                }
            }
        }
        public void Dispose() { Stop(); }
        [MTAThread] static int Main(string[] args) {
            try {
                using (var host=new Host()) {
                    if (args.Length==1 && args[0]=="--check") {
                        host.Scan();
                        Console.WriteLine(Library.Json.Serialize(new {
                            count=host.list.Length, skipped=host.library.Skipped, running=Player.FindEngine(host.library)!=null,
                            types=host.list.GroupBy(p=>p.Kind).ToDictionary(g=>g.Key,g=>g.Count())
                        }));
                    } else host.Run();
                }
                return 0;
            } catch (IOException) { return 0; }
            catch { return 1; }
        }
    }
}
