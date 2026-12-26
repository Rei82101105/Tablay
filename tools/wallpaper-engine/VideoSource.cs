using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Tablay.Wallpapers {
    // A video is either the original file or one bounded MP4 region in a
    // scene. Never unpack a package, execute its scripts or use entry names
    // as file paths. Compressed or unknown textures stay with the real engine.
    sealed class VideoSource {
        public readonly string PathName, Name, Mime;
        public readonly long Start, Size;
        VideoSource(string file, string name, long start, long size, string mime) {
            PathName=file; Name=name; Start=start; Size=size; Mime=mime;
        }
        static long BigEndian(byte[] data, int i) {
            return (long)data[i]<<24 | (long)data[i+1]<<16 | (long)data[i+2]<<8 | data[i+3];
        }
        // Check the MP4 box boundaries as well as the signature. A TEX may
        // contain trailing non-media bytes; do not include those on export.
        static long VideoLength(FileStream file, long from, long limit) {
            bool video=false, metadata=false;
            var header=new byte[16];
            long pos=from;
            for (int i=0;i<4096 && pos<=limit-8;i++) {
                file.Position=pos;
                if (file.Read(header,0,8)!=8) break;
                string type=Encoding.ASCII.GetString(header,4,4);
                if ((i==0 && type!="ftyp") || !Regex.IsMatch(type,"^[A-Za-z0-9 ]{4}$")) break;
                long size=BigEndian(header,0);
                if (size==1) {
                    if (pos>limit-16 || file.Read(header,8,8)!=8 || header[8]>=128) break;
                    size=BigEndian(header,8)<<32 | BigEndian(header,12);
                    if (size<16) break;
                } else if (size==0 && type=="mdat") size=limit-pos;
                if (size<8 || size>limit-pos) break;
                if (type=="mdat") video=true;
                if (type=="moov") metadata=true;
                pos+=size;
            }
            return video && metadata ? pos-from : 0;
        }
        struct Entry { public long Offset, Size; }
        static VideoSource Package(Project p) {
            using (var stream=File.OpenRead(p.Entry))
            using (var reader=new BinaryReader(stream)) {
                if (reader.ReadInt32()!=8 || !Regex.IsMatch(Encoding.ASCII.GetString(reader.ReadBytes(8)),@"^PKGV[0-9]{4}$")) return null;
                int count=reader.ReadInt32();
                if (count<1 || count>100000) return null;
                var media=new List<Entry>();
                for (int i=0;i<count;i++) {
                    int n=reader.ReadInt32();
                    if (n<1 || n>1024 || stream.Position>8388608) return null;
                    string name=Encoding.UTF8.GetString(reader.ReadBytes(n));
                    var part=new Entry { Offset=reader.ReadUInt32(), Size=reader.ReadUInt32() };
                    if (part.Size>48 && Regex.IsMatch(name,@"\.(tex|mp4|m4v)$",RegexOptions.IgnoreCase)) media.Add(part);
                }
                long origin=stream.Position;
                media.Sort((a,b)=>b.Size.CompareTo(a.Size));
                VideoSource best=null;
                int inspected=0;
                foreach (var part in media) {
                    if (++inspected>2048 || (best!=null && part.Size<=best.Size)) break;
                    long begin=origin+part.Offset, end=begin+part.Size;
                    if (end>stream.Length) continue;
                    stream.Position=begin;
                    var prefix=reader.ReadBytes((int)Math.Min(part.Size,256));
                    for (int j=4;j<=prefix.Length-4;j++) {
                        if (prefix[j]!=102 || prefix[j+1]!=116 || prefix[j+2]!=121 || prefix[j+3]!=112) continue;
                        var start=begin+j-4;
                        long size=VideoLength(stream,start,end);
                        if (size>0 && (best==null || size>best.Size))
                            best=new VideoSource(p.Entry,Path.GetFileName(p.Folder)+".mp4",start,size,"video/mp4");
                    }
                }
                return best;
            }
        }
        public static VideoSource Find(Project p) {
            if (!p.Ready) return null;
            string ext=Path.GetExtension(p.Entry).ToLowerInvariant();
            if (p.Kind=="video") {
                string mime=ext==".webm" ? "video/webm" : ext==".mp4" || ext==".m4v" ? "video/mp4" : "";
                return new VideoSource(p.Entry,Path.GetFileName(p.Entry),0,p.Size,mime);
            }
            if (p.Kind=="scene" && ext==".pkg") {
                try { return Package(p); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
            return null;
        }
        public FileStream Open() {
            if (!Library.Regular(PathName)) throw new InvalidDataException();
            var input=File.OpenRead(PathName);
            if (Start>input.Length-Size || Size<=0) { input.Dispose(); throw new InvalidDataException(); }
            input.Position=Start;
            return input;
        }
        public void Save(string target) {
            using (var input=Open())
            using (var output=new FileStream(target,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                var chunk=new byte[128*1024];
                long left=Size;
                while (left>0) {
                    int n=input.Read(chunk,0,(int)Math.Min(left,chunk.Length));
                    if (n==0) throw new EndOfStreamException();
                    output.Write(chunk,0,n);
                    left-=n;
                }
            }
        }
    }
}