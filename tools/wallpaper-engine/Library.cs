using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace Tablay.Wallpapers {
    sealed class Project {
        public string Id, Folder, Kind, Source, Title, Entry, Cover, Stamp;
        public long Size, ConfigTime, EntryTime, CoverTime;
        public string Config { get { return Path.Combine(Folder, "project.json"); } }
        public bool Ready { get { return Entry != null; } }
        public bool ScenePackage {
            get { return Ready && Kind=="scene" && Size>=16 && Size<=128L*1024*1024 &&
                String.Equals(Path.GetExtension(Entry),".pkg",StringComparison.OrdinalIgnoreCase); }
        }
        public object Info() {
            var movie=VideoSource.Find(this);
            return new { id=Id, title=Title, kind=Kind, source=Source, ready=Ready, cover=Cover!=null,
                size=Size, stamp=Stamp, folder=Path.GetFileName(Folder), package=ScenePackage,
                clip=Kind=="scene" && movie!=null, mime=movie==null ? "" : movie.Mime, movieSize=movie==null ? 0 : movie.Size };
        }
    }

    // Only the native side resolves filenames. Incoming requests contain
    // opaque project IDs, never a directory, executable or command line.
    sealed class Library {
        public static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength=2097152, RecursionLimit=80 };
        public readonly Dictionary<string,Project> Projects = new Dictionary<string,Project>();
        public int Skipped;
        readonly HashSet<string> roots = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        public readonly HashSet<string> Engines = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        const string Steam = @"HKEY_CURRENT_USER\Software\Valve\Steam";
        const string SteamApp = @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Steam App 431960";
        const string Steam32 = @"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Valve\Steam";
        static string Reg(string key, string value) {
            try { return Registry.GetValue(key, value, null) as string; } catch { return null; }
        }
        public static string Hash(string name) {
            using (var sha = SHA256.Create()) {
                return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(name.ToUpperInvariant())), 0, 16).Replace("-","").ToLowerInvariant();
            }
        }
        static string Local(string folder) {
            if (String.IsNullOrWhiteSpace(folder) || !Regex.IsMatch(folder, @"^[A-Za-z]:[\\/]")) return null;
            try {
                var path=Path.GetFullPath(folder).TrimEnd('\\');
                if (path.Length<=3 || new DriveInfo(path.Substring(0,3)).DriveType==DriveType.Network) return null;
                var dir=new DirectoryInfo(path);
                for (var part=dir; part!=null; part=part.Parent)
                    if (!part.Exists || (part.Attributes&FileAttributes.ReparsePoint)!=0) return null;
                return path;
            } catch { return null; }
        }
        public static bool Regular(string file) {
            return File.Exists(file) && (File.GetAttributes(file) & FileAttributes.ReparsePoint)==0;
        }
        static bool SafeName(string relative) {
            if (String.IsNullOrWhiteSpace(relative) || relative.IndexOfAny(new[]{':','\0','"','*','?','|','<','>'})>=0) return false;
            return relative.Replace('/','\\').Split('\\').All(part=>part=="." ||
                (part.Length>0 && !part.EndsWith(".") && !part.EndsWith(" ") && !part.Any(Char.IsControl) &&
                 !Regex.IsMatch(part,@"^(?:nul|aux|con|prn|com[0-9]|lpt[0-9])(?:\.|$)",RegexOptions.IgnoreCase)));
        }
        static string Child(string folder, string relative) {
            if (!SafeName(relative)) return null;
            var path=folder;
            foreach (var part in relative.Replace('/','\\').Split('\\')) {
                if (part==".") continue;
                path=Path.Combine(path,part);
                if (!File.Exists(path) && !Directory.Exists(path)) return null;
                if ((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0) return null;
            }
            return Regular(path) ? path : null;
        }
        static string Field(IDictionary<string,object> data,string key) {
            object value;
            return data.TryGetValue(key,out value) && value is string ? (string)value : "";
        }
        static bool Is(string path, string extensions) {
            return path!=null && extensions.Split(' ').Contains(Path.GetExtension(path).ToLowerInvariant());
        }
        static Project Read(string folder,string source) {
            if (Local(folder)==null) return null;
            string path=Path.Combine(folder,"project.json");
            if (!Regular(path) || new FileInfo(path).Length>2097152) return null;
            var data=Json.Deserialize<Dictionary<string,object>>(System.IO.File.ReadAllText(path,Encoding.UTF8));
            var title=Field(data,"title").Trim();
            if (title.Length==0) title=Path.GetFileName(folder);
            var file=Field(data,"file");
            string kind=Field(data,"type").Trim().ToLowerInvariant();
            string entry=Child(folder,file);
            var cover=Child(folder,Field(data,"preview"));
            if (cover==null) {
                foreach (var name in new[]{"preview.jpg","preview.png","preview.gif","preview.jpeg","preview.webp"}) {
                    cover=Child(folder,name);
                    if (cover!=null) break;
                }
            }
            if (!Is(cover,".jpg .jpeg .png .gif .webp .bmp .avif")) cover=null;
            var pkg=Child(folder,"scene.pkg");
            if (kind=="picture") kind="image";
            if ((kind=="scene" || kind=="web" || kind=="") && pkg==null && entry==null) {
                var packages=Directory.EnumerateFiles(folder,"*.pkg").Take(2).ToArray();
                if (packages.Length==1) pkg=Child(folder,Path.GetFileName(packages[0]));
            }
            if (kind=="") {
                if (Is(file,".mp4 .m4v .webm .avi .mkv .mov .wmv")) kind="video";
                else if (Is(file,".html .htm")) kind="web";
                else if (Is(file,".jpg .jpeg .png .webp .avif .gif .bmp")) kind="image";
                else if (Is(file,".exe")) kind="application";
                else if (Is(file,".json .pkg") || pkg!=null || Child(folder,"scene.json")!=null) kind="scene";
            }
            switch (kind) {
                case "scene": entry=Is(entry,".json .pkg") && !String.Equals(entry,path,StringComparison.OrdinalIgnoreCase)
                    ? entry : pkg ?? Child(folder,"scene.json"); break;
                case "web": entry=Is(entry,".html .htm .pkg") ? entry : pkg ?? Child(folder,"index.html"); break;
                case "video": if (!Is(entry,".mp4 .m4v .webm .avi .mkv .mov .wmv .mpeg .mpg")) entry=null; break;
                case "image": if (!Is(entry,".png .jpg .jpeg .webp .gif .avif .bmp")) entry=null; break;
                case "app": case "application": kind="application"; if (!Is(entry,".exe")) entry=null; break;
                default: kind="other"; entry=null; break;
            }
            if (!String.IsNullOrEmpty(file) && !SafeName(file)) entry=null;
            if (cover==null && kind=="image") cover=entry;
            long configTime=File.GetLastWriteTimeUtc(path).Ticks;
            long coverTime=cover==null ? 0 : File.GetLastWriteTimeUtc(cover).Ticks;
            long entryTime=entry==null ? 0 : File.GetLastWriteTimeUtc(entry).Ticks;
            long stamp=(Math.Max(configTime,Math.Max(entryTime,coverTime))-621355968000000000L)/10000;
            return new Project { Id=Hash(folder), Folder=folder, Kind=kind, Entry=entry, ConfigTime=configTime,
                EntryTime=entryTime, CoverTime=coverTime, Size=entry==null ? 0 : new FileInfo(entry).Length,
                Cover=cover, Source=source, Title=title.Substring(0,Math.Min(title.Length,180)), Stamp=stamp.ToString() };
        }
        public Project Get(string id) {
            Project project;
            if (id==null || !Projects.TryGetValue(id,out project)) throw new InvalidOperationException("未找到项目，请重新扫描。");
            var check=Read(project.Folder,project.Source);
            if (check==null || check.Stamp!=project.Stamp || check.Entry!=project.Entry || check.Kind!=project.Kind ||
                    check.Cover!=project.Cover || check.Size!=project.Size || check.EntryTime!=project.EntryTime ||
                    check.ConfigTime!=project.ConfigTime || check.CoverTime!=project.CoverTime) throw new InvalidOperationException("项目已更改，请重新扫描。");
            return check;
        }
        void Walk(string folder,string source,int depth) {
            try {
                if ((File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0 || !roots.Add(folder)) return;
                if (File.Exists(Path.Combine(folder,"project.json"))) {
                    var p=Read(folder,source);
                    if (p!=null) Projects[p.Id]=p; else Skipped++;
                    return;
                }
                if (depth>0) foreach (var sub in Directory.EnumerateDirectories(folder)) Walk(sub,source,depth-1);
            } catch { Skipped++; }
        }
        public void AddRoot(string path, string source) {
            var dir=Local(path);
            if (dir!=null) Walk(dir, source, 12);
        }
        void AddEngine(string folder) {
            string engine=Local(folder);
            if (engine==null || !Engines.Add(engine)) return;
            string distribution=Local(Path.Combine(engine,"distribution"));
            if (distribution!=null) Engines.Add(distribution);
            string projects=Local(Path.Combine(engine,"projects"));
            if (projects==null) return;
            try {
                foreach (var sub in Directory.EnumerateDirectories(projects)) {
                    string name=Path.GetFileName(sub).ToLowerInvariant();
                    if (name=="templates") continue;
                    AddRoot(sub, name=="defaultprojects" ? "builtin" : name=="backup" || name=="431960" ? "backup" : "local");
                }
            } catch { Skipped++; }
        }
        public void Scan() {
            Projects.Clear(); roots.Clear(); Engines.Clear(); Skipped=0;
            var libraries=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            Action<string> add=path=>{var dir=Local(path); if (dir!=null) libraries.Add(dir);};
            add(Reg(Steam,"SteamPath"));
            add(Reg(Steam32,"InstallPath"));
            add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),"Steam"));
            foreach (var dir in libraries.ToArray()) {
                foreach (var relative in new[]{@"steamapps\libraryfolders.vdf",@"config\libraryfolders.vdf"}) {
                    try {
                        var vdf=Child(dir,relative);
                        if (!Regular(vdf) || new FileInfo(vdf).Length>4194304) continue;
                        foreach (var line in File.ReadLines(vdf)) {
                            var m=Regex.Match(line,"^\\s*\"(?:path|[0-9]+)\"\\s*\"([a-zA-Z]:[\\\\/][^\"]+)\"",RegexOptions.IgnoreCase);
                            if (m.Success) add(m.Groups[1].Value.Replace(@"\\",@"\"));
                        }
                    } catch { Skipped++; }
                }
            }
            var install=Local(Reg(SteamApp,"InstallLocation"));
            if (install!=null) {
                AddEngine(install);
                var common=Directory.GetParent(install);
                if (common!=null && common.Parent!=null && common.Parent.Name.Equals("steamapps",StringComparison.OrdinalIgnoreCase))
                    add(common.Parent.Parent.FullName);
            }
            foreach (var dir in libraries) {
                AddEngine(Path.Combine(dir,@"steamapps\common\wallpaper_engine"));
                AddRoot(Path.Combine(dir,@"steamapps\workshop\content\431960"),"workshop");
            }
        }
        public static string Thumbnail(Project project) {
            if (project.Cover==null || new FileInfo(project.Cover).Length>40*1024*1024) return null;
            using (var input=Image.FromFile(project.Cover)) {
                if ((long)input.Width*input.Height>50000000) return null;
                double scale=Math.Min(1,360.0/Math.Max(input.Width,input.Height));
                using (var bmp=new Bitmap(Math.Max(1,(int)(input.Width*scale)),Math.Max(1,(int)(input.Height*scale)),PixelFormat.Format24bppRgb))
                using (var g=Graphics.FromImage(bmp))
                using (var ms=new MemoryStream()) {
                    g.InterpolationMode=InterpolationMode.HighQualityBilinear;
                    g.DrawImage(input,0,0,bmp.Width,bmp.Height);
                    bmp.Save(ms,ImageFormat.Jpeg);
                    return Convert.ToBase64String(ms.ToArray());
                }
            }
        }
    }
}
