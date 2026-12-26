// Full ships a precompiled host. Registration is local to the current user
// and points only at the exact directory or single extension ID confirmed here.
using Microsoft.Win32;
using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Tablay.Setup {
    public sealed class Installer {
        const string Host = "io.tablay.wallpaper";
#if EDGE
        internal const string Browser = "Edge", Vendor = @"Microsoft\Edge";
#elif CHROME
        internal const string Browser = "Chrome", Vendor = @"Google\Chrome";
#elif FIREFOX
        internal const string Browser = "Firefox", Vendor = @"Mozilla";
#else
#error Specify the target browser
#endif
        internal const string Key = @"Software\" + Vendor + @"\NativeMessagingHosts\" + Host;
        readonly string folder, manifest, program;
        readonly Func<string> read;
        readonly Action<string> write;

        public Installer(string directory, Func<string> get, Action<string> set) {
            folder = Path.GetFullPath(directory);
            program = Path.Combine(folder, "TablayWallpaper.exe");
            manifest = Path.Combine(folder, Browser.ToLowerInvariant() + ".json");
            read = get;
            write = set;
        }

        static byte[] Resource(string name) {
            using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            using (var bytes = new MemoryStream()) {
                input.CopyTo(bytes);
                return bytes.ToArray();
            }
        }

        public static bool Matches(string extension) {
            string json = Path.Combine(extension, "manifest.json");
            return File.Exists(Path.Combine(extension, "index.html")) && File.Exists(json)
                && new FileInfo(json).Length < 1024*1024 && Resource("manifest").SequenceEqual(File.ReadAllBytes(json));
        }

        // Chromium derives an unpacked extension's ID from the original
        // UTF-16 Windows path. Do not resolve user-selected junction names.
        static string ExtensionId(string extension) {
            string path = Path.GetFullPath(extension).TrimEnd('\\');
            path = Char.ToUpperInvariant(path[0]) + path.Substring(1);
            using (var sha = SHA256.Create()) {
                byte[] hash = sha.ComputeHash(Encoding.Unicode.GetBytes(path));
                var id = new StringBuilder(32);
                for (int i = 0; i < 16; i++) {
                    id.Append((char)('a' + (hash[i] >> 4)));
                    id.Append((char)('a' + (hash[i] & 15)));
                }
                return id.ToString();
            }
        }

        byte[] Registration(string id) {
            var json = new JavaScriptSerializer();
            string text = json.Serialize(new {
                name = Host, description = "Tablay local Wallpaper Engine projects", path = program, type = "stdio",
#if FIREFOX
                allowed_extensions = new[] { "tablay@rei82101105.github.io" }
#else
                allowed_origins = new[] { "chrome-extension://" + id + "/" }
#endif
            });
            return new UTF8Encoding(false).GetBytes(text);
        }

        void CheckPaths() {
            foreach (var path in new[] {Path.GetDirectoryName(folder), folder, program, manifest}) {
                if ((File.Exists(path) || Directory.Exists(path)) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("检测到重定向的安装位置，未改动现有连接。");
            }
            var existing = read();
            if (!String.IsNullOrEmpty(existing) && !String.Equals(existing, manifest, StringComparison.OrdinalIgnoreCase))
                throw new IOException("当前浏览器已连接到其他位置，请先移除旧连接。");
        }

        static void Replace(string path, byte[] bytes) {
            if (bytes == null) { File.Delete(path); return; }
            if (File.Exists(path) && File.ReadAllBytes(path).SequenceEqual(bytes)) return;
            string temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try {
                File.WriteAllBytes(temp, bytes);
                if (File.Exists(path)) File.Replace(temp, path, null);
                else File.Move(temp, path);
            } finally { if (File.Exists(temp)) File.Delete(temp); }
        }

        public void Install(string extension) {
            if (!Matches(extension)) throw new IOException("请选择此版本 " + Browser + " Full 包中含有 manifest.json 的扩展目录。");
            Register(ExtensionId(extension));
        }

#if !FIREFOX
        public void InstallStore(string id) {
            if (String.IsNullOrEmpty(id) || !System.Text.RegularExpressions.Regex.IsMatch(id, @"\A[a-p]{32}\z"))
                throw new IOException("请从 Tablay 的「设置 → 壁纸引擎」复制 32 位扩展 ID。");
            Register(id);
        }
#endif
        void Register(string id) {
            CheckPaths();
            byte[] exe = Resource("helper"), json = Registration(id);
            Directory.CreateDirectory(folder);
            byte[] oldProgram = File.Exists(program) ? File.ReadAllBytes(program) : null;
            byte[] oldManifest = File.Exists(manifest) ? File.ReadAllBytes(manifest) : null;
            try {
                Replace(program, exe);
                Replace(manifest, json);
                write(manifest);
                if (!String.Equals(read(), manifest, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("未能确认当前用户的连接注册，请检查写入权限。");
            } catch {
                Replace(manifest, oldManifest);
                Replace(program, oldProgram);
                throw;
            }
        }

        public void Remove() {
            CheckPaths();
            if (!String.IsNullOrEmpty(read())) write(null);
            File.Delete(manifest);
            if (!Directory.Exists(folder)) return;
            if (!Directory.EnumerateFiles(folder, "*.json").Any()) File.Delete(program);
            if (!Directory.EnumerateFileSystemEntries(folder).Any()) Directory.Delete(folder, false);
        }
    }

    static class Setup {
        static string Read() {
            using (var key = Registry.CurrentUser.OpenSubKey(Installer.Key))
                return key == null ? null : key.GetValue("") as string;
        }
        static void Write(string path) {
            if (String.IsNullOrEmpty(path)) Registry.CurrentUser.DeleteSubKey(Installer.Key, false);
            else using (var key = Registry.CurrentUser.CreateSubKey(Installer.Key)) key.SetValue("", path, RegistryValueKind.String);
        }

        [STAThread]
        static void Main() {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Tablay\WallpaperEngine");
            var installer = new Installer(folder, Read, Write);
            using (var form = new Form()) {
                form.Text = "Tablay  ·  " + Installer.Browser;
                form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                form.Font = new Font("Microsoft YaHei UI", 9F);
                form.StartPosition = FormStartPosition.CenterScreen;
                form.FormBorderStyle = FormBorderStyle.FixedDialog;
                form.MaximizeBox = form.MinimizeBox = false;
                form.BackColor = Color.FromArgb(245, 248, 251);
                form.ClientSize = new Size(490, 238);
                var title = new Label { Text = "连接 Wallpaper Engine", AutoSize = true, Left = 22, Top = 19,
                    Font = new Font(form.Font.FontFamily, 14F, FontStyle.Bold) };
                var hint = new Label { Text = "将壁纸助手安装到当前用户。仅授权下方的 " + Installer.Browser +
                    " 扩展访问，不会启动壁纸引擎。", Left = 24, Top = 59, Width = 446, Height = 44 };
                var path = new TextBox { Left = 24, Top = 111, Width = 355, ReadOnly = true,
                    Text = root };
                var select = new Button { Text = "选择目录", Left = 388, Top = 108, Width = 80, Height = 30 };
                var remove = new Button { Text = "移除连接", Left = 24, Top = 179, Width = 94, Height = 35 };
                var install = new Button { Text = "安装或修复", Left = 340, Top = 179, Width = 128, Height = 35,
                    BackColor = Color.FromArgb(46, 102, 218), ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
                var cancel = new Button { Text = "取消", Left = 245, Top = 179, Width = 86, Height = 35, DialogResult = DialogResult.Cancel };
                form.Controls.AddRange(new Control[] { title, hint, path, select, remove, cancel, install });
#if !FIREFOX
                form.ClientSize = new Size(490, 267);
                install.Top = cancel.Top = remove.Top = 208;
                var store = new CheckBox { Text = "商店 / CRX 安装的 Tablay", AutoSize = true, Left = 24, Top = 155 };
                var identity = new TextBox { Left = 24, Top = 111, Width = 444, Visible = false };
                string pathHint = hint.Text;
                store.CheckedChanged += delegate {
                    path.Visible = select.Visible = !store.Checked;
                    identity.Visible = store.Checked;
                    hint.Text = store.Checked ?
                        "打开 Tablay「设置 → 壁纸引擎」，复制并粘贴扩展 ID。请核对来源，只有该扩展能连接本机。" : pathHint;
                    if (store.Checked) identity.Focus();
                };
                form.Controls.AddRange(new Control[] { store, identity });
                store.Checked = !Installer.Matches(root);
#endif
                form.AcceptButton = install;
                form.CancelButton = cancel;
                select.Click += delegate {
                    using (var dialog = new FolderBrowserDialog { Description = "选择已加载的 Tablay 扩展目录", ShowNewFolderButton = false }) {
                        if (dialog.ShowDialog(form) == DialogResult.OK) path.Text = dialog.SelectedPath;
                    }
                };
                EventHandler act = delegate(object sender, EventArgs e) {
                    bool uninstall = sender == remove;
                    try {
                        if (uninstall) {
                            if (MessageBox.Show(form, "仅移除 " + Installer.Browser + " 的连接？扩展和壁纸文件会保留。",
                                form.Text, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
                            installer.Remove();
                        }
#if !FIREFOX
                        else if (store.Checked) installer.InstallStore(identity.Text.Trim());
#endif
                        else installer.Install(path.Text);
                        MessageBox.Show(form, uninstall ? "连接已移除。" :
                            "已为 " + Installer.Browser + " 注册壁纸助手。打开 Tablay「设置 → 壁纸引擎」，点「连接本机」并允许访问。已授权时直接重新扫描。",
                            form.Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                        form.Close();
                    } catch (Exception ex) {
                        MessageBox.Show(form, ex.Message, form.Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    }
                };
                install.Click += act;
                remove.Click += act;
                form.ShowDialog();
            }
        }
    }
}
