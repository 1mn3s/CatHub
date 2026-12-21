using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("CatHub Instalador")]
[assembly: AssemblyDescription("Instalador padronizado do CatHub com escolha de pastas")]
[assembly: AssemblyProduct("CatHub")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace CatHubInstaller
{
    internal static class NativeMethods
    {
        [DllImport("user32.dll")]
        internal static extern bool SetProcessDPIAware();
    }

    internal sealed class InstallConfig
    {
        public string InstallDir;
        public string ExecutableName = "CatHub.exe";
        public string DataDir;
        public string UploadDir;
        public string RuntimeDir;
        public string ImportDataFrom;
        public string TailscaleIp;
        public string PortalUrl;
        public bool CreateDesktopShortcut = true;
        public bool CreateStartMenuShortcut = true;
        public bool RegisterWindowsUninstall = true;
    }

    internal static class InstallerCore
    {
        public const string AppName = "CatHub";
        public const string AppVersion = "1.0.0";
        public const string PayloadSha256 = "";
        public const string UninstallRegPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\CatHub";
        public const string PayloadResourceName = "CatHub.exe.gz";
        public const string IconResourceName = "icon.ico";

        public static void VerifyInstalledVersion(string exe)
        {
            var expected = new Version(AppVersion.Split('-')[0]);
            var actual = FileVersionInfo.GetVersionInfo(exe);
            if (actual.FileMajorPart != expected.Major || actual.FileMinorPart != expected.Minor ||
                actual.FileBuildPart != expected.Build)
                throw new InvalidOperationException("O executável instalado não corresponde à versão " + AppVersion + ".");
            if (!string.IsNullOrEmpty(PayloadSha256))
            {
                using (var sha = SHA256.Create())
                using (var stream = File.OpenRead(exe))
                {
                    string hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
                    if (!string.Equals(hash, PayloadSha256, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidOperationException("O executável extraído não corresponde ao pacote verificado.");
                }
            }
        }

        public static string InstalledExecutable(InstallConfig cfg)
        {
            return Path.Combine(cfg.InstallDir, cfg.ExecutableName);
        }

        private static string JsonString(string value)
        {
            return "\"" + (value ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"")
                .Replace("\r", "\\r").Replace("\n", "\\n").Replace("\t", "\\t") + "\"";
        }

        public static void WriteUpdateResult(InstallConfig cfg, string status, string error)
        {
            Directory.CreateDirectory(cfg.DataDir);
            File.WriteAllText(Path.Combine(cfg.DataDir, "updates-install-result.json"),
                "{\"status\":" + JsonString(status) + ",\"version\":" + JsonString(AppVersion) +
                ",\"error\":" + JsonString(error) + ",\"exePath\":" + JsonString(InstalledExecutable(cfg)) +
                ",\"payloadSha256\":" + JsonString(PayloadSha256) + "}", new UTF8Encoding(false));
        }

        public static string DefaultLocalAppData()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                AppName
            );
        }

        public static string DefaultDocumentsDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                AppName
            );
        }

        public static string DefaultPathsIniLocation()
        {
            return Path.Combine(DefaultLocalAppData(), "cathub-paths.ini");
        }

        public static bool HasEmbeddedPayload()
        {
            var asm = Assembly.GetExecutingAssembly();
            using (var stream = asm.GetManifestResourceStream(PayloadResourceName))
            {
                return stream != null && stream.Length > 0;
            }
        }

        public static Icon LoadEmbeddedIcon()
        {
            try
            {
                var asm = Assembly.GetExecutingAssembly();
                using (var stream = asm.GetManifestResourceStream(IconResourceName))
                {
                    if (stream != null) return new Icon(stream);
                }
            }
            catch { }
            return SystemIcons.Application;
        }

        public static InstallConfig LoadExistingOrDefaultConfig()
        {
            var cfg = BuildPresetStandard();
            var candidates = new List<string>();
            try
            {
                string selfDir = Path.GetDirectoryName(Application.ExecutablePath);
                if (!string.IsNullOrEmpty(selfDir))
                {
                    candidates.Add(Path.Combine(selfDir, "cathub-paths.ini"));
                }
            }
            catch { }
            candidates.Add(DefaultPathsIniLocation());

            foreach (var file in candidates)
            {
                if (!File.Exists(file)) continue;
                try
                {
                    var map = ParseIni(File.ReadAllText(file, Encoding.UTF8));
                    string v;
                    if (map.TryGetValue("INSTALL_DIR", out v) && !string.IsNullOrWhiteSpace(v)) cfg.InstallDir = v;
                    if (map.TryGetValue("EXE_NAME", out v) && !string.IsNullOrWhiteSpace(v)) cfg.ExecutableName = v;
                    if (map.TryGetValue("DATA_DIR", out v) && !string.IsNullOrWhiteSpace(v)) cfg.DataDir = v;
                    if (map.TryGetValue("UPLOAD_DIR", out v) && !string.IsNullOrWhiteSpace(v)) cfg.UploadDir = v;
                    if (map.TryGetValue("RUNTIME_DIR", out v) && !string.IsNullOrWhiteSpace(v)) cfg.RuntimeDir = v;
                    if (map.TryGetValue("TAILSCALE_IP", out v)) cfg.TailscaleIp = v;
                    if (map.TryGetValue("PORTAL_URL", out v)) cfg.PortalUrl = v;
                    break;
                }
                catch { }
            }

            return cfg;
        }

        public static InstallConfig BuildPresetStandard()
        {
            string baseDir = DefaultLocalAppData();
            return new InstallConfig
            {
                InstallDir = baseDir,
                DataDir = Path.Combine(baseDir, "data"),
                UploadDir = Path.Combine(baseDir, "data", "uploads"),
                RuntimeDir = Path.Combine(baseDir, "runtime"),
                ImportDataFrom = "",
                TailscaleIp = "",
                PortalUrl = ""
            };
        }

        public static InstallConfig BuildPresetDocuments()
        {
            string appDir = DefaultLocalAppData();
            string docs = DefaultDocumentsDir();
            return new InstallConfig
            {
                InstallDir = appDir,
                DataDir = Path.Combine(docs, "Dados"),
                UploadDir = Path.Combine(docs, "Uploads"),
                RuntimeDir = Path.Combine(appDir, "runtime"),
                ImportDataFrom = "",
                TailscaleIp = "",
                PortalUrl = ""
            };
        }

        public static InstallConfig BuildPresetPortable()
        {
            string root = @"C:\CatHub";
            return new InstallConfig
            {
                InstallDir = Path.Combine(root, "app"),
                DataDir = Path.Combine(root, "data"),
                UploadDir = Path.Combine(root, "uploads"),
                RuntimeDir = Path.Combine(root, "runtime"),
                ImportDataFrom = "",
                TailscaleIp = "",
                PortalUrl = ""
            };
        }

        public static Dictionary<string, string> ParseIni(string content)
        {
            var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrEmpty(content)) return dict;
            foreach (var raw in content.Split(new[] { "\r\n", "\n" }, StringSplitOptions.None))
            {
                var line = raw.Trim().TrimStart('\uFEFF');
                if (line.Length == 0 || line.StartsWith("#") || line.StartsWith(";")) continue;
                int eq = line.IndexOf('=');
                if (eq <= 0) continue;
                string key = line.Substring(0, eq).Trim();
                string val = line.Substring(eq + 1).Trim();
                dict[key] = val;
            }
            return dict;
        }

        public static string SerializeIni(InstallConfig cfg)
        {
            var sb = new StringBuilder();
            sb.AppendLine("# CatHub - Configuracao de Pastas Padronizadas");
            sb.AppendLine("# Voce pode editar estes caminhos ou reexecutar CatHub-Setup.exe");
            sb.AppendLine("INSTALL_DIR=" + (cfg.InstallDir ?? "").Trim());
            sb.AppendLine("EXE_NAME=" + cfg.ExecutableName);
            sb.AppendLine("DATA_DIR=" + (cfg.DataDir ?? "").Trim());
            sb.AppendLine("UPLOAD_DIR=" + (cfg.UploadDir ?? "").Trim());
            sb.AppendLine("RUNTIME_DIR=" + (cfg.RuntimeDir ?? "").Trim());
            sb.AppendLine("TAILSCALE_IP=" + (cfg.TailscaleIp ?? "").Trim());
            sb.AppendLine("PORTAL_URL=" + (cfg.PortalUrl ?? "").Trim());
            return sb.ToString();
        }

        public static void ValidateConfig(InstallConfig cfg)
        {
            if (string.IsNullOrWhiteSpace(cfg.InstallDir))
                throw new InvalidOperationException("Informe a pasta de instalação do programa.");
            if (string.IsNullOrWhiteSpace(cfg.DataDir))
                throw new InvalidOperationException("Informe a pasta de dados (banco e notas).");
            if (string.IsNullOrWhiteSpace(cfg.UploadDir))
                throw new InvalidOperationException("Informe a pasta de uploads (PDFs e imagens).");
            if (string.IsNullOrWhiteSpace(cfg.RuntimeDir))
                throw new InvalidOperationException("Informe a pasta de runtime/cache.");

            cfg.InstallDir = Path.GetFullPath(cfg.InstallDir.Trim());
            if (string.IsNullOrWhiteSpace(cfg.ExecutableName) ||
                cfg.ExecutableName != Path.GetFileName(cfg.ExecutableName) ||
                !cfg.ExecutableName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ||
                cfg.ExecutableName.Equals("CatHub-Setup.exe", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Nome do executável de destino inválido.");
            cfg.DataDir = Path.GetFullPath(cfg.DataDir.Trim());
            cfg.UploadDir = Path.GetFullPath(cfg.UploadDir.Trim());
            cfg.RuntimeDir = Path.GetFullPath(cfg.RuntimeDir.Trim());
            cfg.ImportDataFrom = string.IsNullOrWhiteSpace(cfg.ImportDataFrom)
                ? ""
                : Path.GetFullPath(cfg.ImportDataFrom.Trim());
        }

        public static void StopRunningCatHub(string targetExe = null, string runtimeDir = null)
        {
            try
            {
                foreach (var proc in Process.GetProcessesByName(targetExe == null ? "CatHub" : Path.GetFileNameWithoutExtension(targetExe)))
                {
                    try
                    {
                        if (targetExe != null && !string.Equals(
                            Path.GetFullPath(proc.MainModule.FileName), Path.GetFullPath(targetExe),
                            StringComparison.OrdinalIgnoreCase)) continue;
                        if (!proc.HasExited)
                        {
                            proc.Kill();
                            proc.WaitForExit(3000);
                        }
                    }
                    catch { }
                }
            }
            catch { }

            if (!string.IsNullOrWhiteSpace(runtimeDir))
            {
                try
                {
                    string normalizedRuntime = Path.GetFullPath(runtimeDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                        + Path.DirectorySeparatorChar;
                    foreach (var proc in Process.GetProcessesByName("node"))
                    {
                        try
                        {
                            string exePath = Path.GetFullPath(proc.MainModule.FileName);
                            if (!exePath.StartsWith(normalizedRuntime, StringComparison.OrdinalIgnoreCase)) continue;
                            if (!proc.HasExited)
                            {
                                proc.Kill();
                                proc.WaitForExit(3000);
                            }
                        }
                        catch { }
                    }
                }
                catch { }
            }
        }

        public static void RunInstall(InstallConfig cfg, Action<int, string> report)
        {
            ValidateConfig(cfg);
            if (!HasEmbeddedPayload())
                throw new InvalidOperationException("Pacote CatHub.exe embutido não encontrado neste instalador.");

            report(15, "Criando estrutura padronizada de pastas...");
            Directory.CreateDirectory(cfg.InstallDir);
            Directory.CreateDirectory(cfg.DataDir);
            Directory.CreateDirectory(cfg.UploadDir);
            Directory.CreateDirectory(cfg.RuntimeDir);

            report(30, "Extraindo aplicativo CatHub.exe...");
            string targetExe = InstalledExecutable(cfg);
            string tempExe = targetExe + ".tmp";
            var asm = Assembly.GetExecutingAssembly();
            using (var resStream = asm.GetManifestResourceStream(PayloadResourceName))
            using (var gz = new GZipStream(resStream, CompressionMode.Decompress))
            using (var outFile = File.Create(tempExe))
            {
                gz.CopyTo(outFile);
            }
            // Verify the complete payload before closing the running application.
            VerifyInstalledVersion(tempExe);
            report(40, "Pacote verificado. Atualizando o aplicativo em execução...");
            StopRunningCatHub(targetExe, cfg.RuntimeDir);
            Exception lastDeleteErr = null;
            for (int attempt = 0; attempt < 20; attempt++)
            {
                try
                {
                    // Atomic replacement leaves the previous executable available on failure.
                    if (File.Exists(targetExe)) File.Replace(tempExe, targetExe, targetExe + ".previous", true);
                    else File.Move(tempExe, targetExe);
                    lastDeleteErr = null;
                    break;
                }
                catch (Exception ex)
                {
                    lastDeleteErr = ex;
                    StopRunningCatHub(targetExe, cfg.RuntimeDir);
                    System.Threading.Thread.Sleep(400);
                }
            }
            if (lastDeleteErr != null)
            {
                TryDeleteFile(tempExe);
                throw new InvalidOperationException("Não foi possível substituir CatHub.exe (feche o aplicativo e tente novamente): " + lastDeleteErr.Message);
            }

            VerifyInstalledVersion(targetExe);
            TryDeleteFile(targetExe + ".previous");

            report(55, "Salvando ícone e configurando caminhos...");
            string iconPath = Path.Combine(cfg.InstallDir, "icon.ico");
            using (var iconStream = asm.GetManifestResourceStream(IconResourceName))
            {
                if (iconStream != null)
                {
                    using (var outIcon = File.Create(iconPath))
                    {
                        iconStream.CopyTo(outIcon);
                    }
                }
            }

            string iniContent = SerializeIni(cfg);
            File.WriteAllText(Path.Combine(cfg.InstallDir, "cathub-paths.ini"), iniContent, new UTF8Encoding(false));

            if (cfg.RegisterWindowsUninstall)
            {
                try
                {
                    string defaultRefDir = DefaultLocalAppData();
                    Directory.CreateDirectory(defaultRefDir);
                    File.WriteAllText(Path.Combine(defaultRefDir, "cathub-paths.ini"), iniContent, new UTF8Encoding(false));
                }
                catch { }
            }

            report(65, "Instalando gerenciador de pastas e desinstalador...");
            string selfExe = Application.ExecutablePath;
            string setupCopy = Path.Combine(cfg.InstallDir, "CatHub-Setup.exe");
            if (!string.Equals(Path.GetFullPath(selfExe), Path.GetFullPath(setupCopy), StringComparison.OrdinalIgnoreCase))
            {
                Exception lastCopyErr = null;
                for (int attempt = 0; attempt < 8; attempt++)
                {
                    try
                    {
                        File.Copy(selfExe, setupCopy, true);
                        lastCopyErr = null;
                        break;
                    }
                    catch (Exception ex)
                    {
                        lastCopyErr = ex;
                        System.Threading.Thread.Sleep(250);
                    }
                }
                if (lastCopyErr != null) throw lastCopyErr;
            }

            if (!string.IsNullOrWhiteSpace(cfg.ImportDataFrom) && Directory.Exists(cfg.ImportDataFrom))
            {
                report(75, "Importando dados existentes sem sobrescrever arquivos...");
                CopyDirectorySafe(cfg.ImportDataFrom, cfg.DataDir);
                string srcUploads = Path.Combine(cfg.ImportDataFrom, "uploads");
                if (Directory.Exists(srcUploads) &&
                    !string.Equals(Path.GetFullPath(srcUploads), Path.GetFullPath(cfg.UploadDir), StringComparison.OrdinalIgnoreCase))
                {
                    CopyDirectorySafe(srcUploads, cfg.UploadDir);
                }
            }

            if (cfg.CreateDesktopShortcut)
            {
                report(84, "Criando atalho na Área de Trabalho...");
                string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                CreateShortcut(
                    Path.Combine(desktop, "CatHub.lnk"),
                    targetExe,
                    "",
                    cfg.InstallDir,
                    "CatHub - Base Pessoal de Estudos e Conhecimento",
                    iconPath
                );
            }

            if (cfg.CreateStartMenuShortcut)
            {
                report(90, "Criando atalhos no Menu Iniciar...");
                string startDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                    AppName
                );
                Directory.CreateDirectory(startDir);
                CreateShortcut(
                    Path.Combine(startDir, "CatHub.lnk"),
                    targetExe,
                    "",
                    cfg.InstallDir,
                    "Abrir CatHub",
                    iconPath
                );
                CreateShortcut(
                    Path.Combine(startDir, "Configurar Pastas do CatHub.lnk"),
                    setupCopy,
                    "",
                    cfg.InstallDir,
                    "Alterar pastas ou atualizar o CatHub",
                    iconPath
                );
                CreateShortcut(
                    Path.Combine(startDir, "Desinstalar CatHub.lnk"),
                    setupCopy,
                    "--uninstall",
                    cfg.InstallDir,
                    "Desinstalar o CatHub",
                    iconPath
                );
            }

            if (cfg.RegisterWindowsUninstall)
            {
                report(95, "Registrando nos Aplicativos Instalados do Windows...");
                RegisterUninstallEntry(cfg, targetExe, setupCopy, iconPath);
            }

            WriteUpdateResult(cfg, "installed", "");
            report(100, "Instalação concluída com sucesso!");
        }

        public static void RunUninstall(InstallConfig cfg, bool removeUserData, Action<int, string> report)
        {
            report(10, "Encerrando processos do CatHub...");
            StopRunningCatHub(null, cfg.RuntimeDir);

            report(30, "Removendo atalhos...");
            if (cfg.CreateDesktopShortcut)
            {
                try
                {
                    string desktopLnk = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                        "CatHub.lnk"
                    );
                    if (File.Exists(desktopLnk)) File.Delete(desktopLnk);
                }
                catch { }
            }

            if (cfg.CreateStartMenuShortcut)
            {
                try
                {
                    string startDir = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                        AppName
                    );
                    if (Directory.Exists(startDir)) Directory.Delete(startDir, true);
                }
                catch { }
            }

            report(55, "Removendo registro do Windows...");
            if (cfg.RegisterWindowsUninstall)
            {
                try
                {
                    Registry.CurrentUser.DeleteSubKeyTree(UninstallRegPath, false);
                }
                catch { }
            }

            report(75, "Removendo arquivos do programa e runtime...");
            if (!string.IsNullOrWhiteSpace(cfg.RuntimeDir) && Directory.Exists(cfg.RuntimeDir))
            {
                try { Directory.Delete(cfg.RuntimeDir, true); } catch { }
            }

            if (!string.IsNullOrWhiteSpace(cfg.InstallDir) && Directory.Exists(cfg.InstallDir))
            {
                TryDeleteFile(InstalledExecutable(cfg));
                TryDeleteFile(Path.Combine(cfg.InstallDir, "icon.ico"));
                TryDeleteFile(Path.Combine(cfg.InstallDir, "cathub-paths.ini"));
            }

            if (removeUserData)
            {
                report(90, "Removendo pastas de dados e uploads conforme solicitado...");
                if (!string.IsNullOrWhiteSpace(cfg.UploadDir) && Directory.Exists(cfg.UploadDir))
                {
                    try { Directory.Delete(cfg.UploadDir, true); } catch { }
                }
                if (!string.IsNullOrWhiteSpace(cfg.DataDir) && Directory.Exists(cfg.DataDir))
                {
                    try { Directory.Delete(cfg.DataDir, true); } catch { }
                }
                TryDeleteFile(DefaultPathsIniLocation());
            }

            report(100, removeUserData
                ? "CatHub e dados removidos com sucesso."
                : "CatHub desinstalado! Seus dados foram preservados em segurança.");
        }

        private static void TryDeleteFile(string path)
        {
            try
            {
                if (File.Exists(path)) File.Delete(path);
            }
            catch { }
        }

        private static void CopyDirectorySafe(string sourceDir, string targetDir)
        {
            if (string.Equals(Path.GetFullPath(sourceDir), Path.GetFullPath(targetDir), StringComparison.OrdinalIgnoreCase))
                return;

            Directory.CreateDirectory(targetDir);
            foreach (var file in Directory.GetFiles(sourceDir))
            {
                string name = Path.GetFileName(file);
                if (name.Equals(".gitkeep", StringComparison.OrdinalIgnoreCase) ||
                    name.EndsWith(".lock", StringComparison.OrdinalIgnoreCase))
                    continue;
                string dest = Path.Combine(targetDir, name);
                if (!File.Exists(dest))
                {
                    File.Copy(file, dest, false);
                }
            }
            foreach (var dir in Directory.GetDirectories(sourceDir))
            {
                string name = Path.GetFileName(dir);
                CopyDirectorySafe(dir, Path.Combine(targetDir, name));
            }
        }

        private static void CreateShortcut(
            string shortcutPath,
            string targetPath,
            string arguments,
            string workingDir,
            string description,
            string iconPath)
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            object shell = Activator.CreateInstance(shellType);
            try
            {
                object shortcut = shellType.InvokeMember(
                    "CreateShortcut",
                    BindingFlags.InvokeMethod,
                    null,
                    shell,
                    new object[] { shortcutPath }
                );
                Type scType = shortcut.GetType();
                scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
                scType.InvokeMember("Arguments", BindingFlags.SetProperty, null, shortcut, new object[] { arguments ?? "" });
                scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDir });
                scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { description });
                if (!string.IsNullOrEmpty(iconPath) && File.Exists(iconPath))
                {
                    scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { iconPath + ",0" });
                }
                scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            }
            finally
            {
                if (Marshal.IsComObject(shell)) Marshal.ReleaseComObject(shell);
            }
        }

        private static void RegisterUninstallEntry(InstallConfig cfg, string exePath, string setupCopy, string iconPath)
        {
            using (var key = Registry.CurrentUser.CreateSubKey(UninstallRegPath))
            {
                if (key == null) return;
                long sizeKb = 55000;
                try
                {
                    if (File.Exists(exePath)) sizeKb = Math.Max(1, new FileInfo(exePath).Length / 1024);
                }
                catch { }

                key.SetValue("DisplayName", AppName);
                key.SetValue("DisplayVersion", AppVersion);
                key.SetValue("Publisher", "CatHub");
                key.SetValue("InstallLocation", cfg.InstallDir);
                key.SetValue("DisplayIcon", File.Exists(iconPath) ? iconPath : exePath);
                key.SetValue("UninstallString", "\"" + setupCopy + "\" --uninstall");
                key.SetValue("ModifyPath", "\"" + setupCopy + "\"");
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                key.SetValue("EstimatedSize", (int)sizeKb, RegistryValueKind.DWord);
            }
        }
    }

    internal sealed class InstallerForm : Form
    {
        private readonly Color bgMain = Color.FromArgb(15, 23, 42);
        private readonly Color bgCard = Color.FromArgb(30, 41, 59);
        private readonly Color bgInput = Color.FromArgb(15, 23, 42);
        private readonly Color borderCol = Color.FromArgb(51, 65, 85);
        private readonly Color textPrimary = Color.FromArgb(241, 245, 249);
        private readonly Color textMuted = Color.FromArgb(148, 163, 184);
        private readonly Color accent = Color.FromArgb(56, 189, 248);
        private readonly Color accentGreen = Color.FromArgb(34, 197, 94);
        private readonly Color accentRed = Color.FromArgb(239, 68, 68);

        private readonly bool uninstallMode;
        private TextBox txtInstallDir;
        private TextBox txtDataDir;
        private TextBox txtUploadDir;
        private TextBox txtRuntimeDir;
        private TextBox txtImportDir;
        private TextBox txtTailscaleIp;
        private TextBox txtPortalUrl;

        private CheckBox chkDesktop;
        private CheckBox chkStartMenu;
        private CheckBox chkRegisterWin;
        private CheckBox chkLaunchAfter;

        private ProgressBar progressBar;
        private Label lblStatus;
        private Button btnInstall;
        private Button btnOpenFolder;
        private Button btnClose;

        private bool installedDone;
        private string installedExePath;
        private string executableName = "CatHub.exe";
        private string installedDirPath;

        public InstallerForm(bool uninstall)
        {
            this.uninstallMode = uninstall;
            var initial = InstallerCore.LoadExistingOrDefaultConfig();
            executableName = initial.ExecutableName;

            this.Text = uninstall
                ? "CatHub — Desinstalador"
                : "CatHub " + InstallerCore.AppVersion + " — Instalador e Organizador de Pastas";
            this.Icon = InstallerCore.LoadEmbeddedIcon();
            this.StartPosition = FormStartPosition.CenterScreen;
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.BackColor = bgMain;
            this.ForeColor = textPrimary;
            this.Font = new Font("Segoe UI", 9.5F, FontStyle.Regular);
            this.ClientSize = uninstall ? new Size(560, 320) : new Size(680, 685);

            if (uninstall)
            {
                BuildUninstallUi(initial);
            }
            else
            {
                BuildInstallUi(initial);
            }
        }

        private void BuildUninstallUi(InstallConfig cfg)
        {
            var header = new Label
            {
                Text = "Desinstalar CatHub",
                Font = new Font("Segoe UI", 16F, FontStyle.Bold),
                ForeColor = textPrimary,
                Location = new Point(24, 20),
                AutoSize = true
            };
            var sub = new Label
            {
                Text = "Pasta instalada: " + cfg.InstallDir + "\nPasta de dados: " + cfg.DataDir,
                ForeColor = textMuted,
                Location = new Point(24, 58),
                Size = new Size(510, 44)
            };

            var chkRemoveData = new CheckBox
            {
                Text = "Também apagar minhas notas, banco de dados e uploads (irreversível)",
                ForeColor = Color.FromArgb(252, 165, 165),
                Location = new Point(24, 118),
                Size = new Size(510, 26),
                Checked = false
            };

            progressBar = new ProgressBar
            {
                Location = new Point(24, 165),
                Size = new Size(510, 20),
                Minimum = 0,
                Maximum = 100
            };

            lblStatus = new Label
            {
                Text = "Por padrão seus estudos e banco de dados são mantidos em segurança.",
                ForeColor = textMuted,
                Location = new Point(24, 195),
                Size = new Size(510, 36)
            };

            var btnRemove = MakeButton("Desinstalar agora", accentRed, Color.White, new Point(24, 250), new Size(180, 40));
            btnClose = MakeButton("Fechar", bgCard, textPrimary, new Point(414, 250), new Size(120, 40));
            btnClose.Click += (s, e) => this.Close();

            btnRemove.Click += async (s, e) =>
            {
                if (chkRemoveData.Checked)
                {
                    var confirm = MessageBox.Show(
                        "Tem certeza que deseja APAGAR permanentemente todas as notas, banco de dados e uploads em:\n\n" +
                        cfg.DataDir + "\n" + cfg.UploadDir,
                        "Confirmar exclusão de dados",
                        MessageBoxButtons.YesNo,
                        MessageBoxIcon.Warning
                    );
                    if (confirm != DialogResult.Yes) return;
                }

                btnRemove.Enabled = false;
                chkRemoveData.Enabled = false;
                try
                {
                    await Task.Run(() => InstallerCore.RunUninstall(cfg, chkRemoveData.Checked, UpdateProgress));
                    lblStatus.ForeColor = accentGreen;
                    btnRemove.Text = "Concluído";
                }
                catch (Exception ex)
                {
                    lblStatus.ForeColor = accentRed;
                    lblStatus.Text = "Erro: " + ex.Message;
                    btnRemove.Enabled = true;
                }
            };

            this.Controls.AddRange(new Control[] { header, sub, chkRemoveData, progressBar, lblStatus, btnRemove, btnClose });
        }

        private void BuildInstallUi(InstallConfig initial)
        {
            int y = 16;

            var lblTitle = new Label
            {
                Text = "CatHub — Instalador Padrão",
                Font = new Font("Segoe UI", 16.5F, FontStyle.Bold),
                ForeColor = textPrimary,
                Location = new Point(24, y),
                AutoSize = true
            };
            var lblBadge = new Label
            {
                Text = "v" + InstallerCore.AppVersion + " · Offline-first",
                Font = new Font("Segoe UI", 9F, FontStyle.Bold),
                ForeColor = accent,
                Location = new Point(530, y + 7),
                AutoSize = true
            };
            this.Controls.Add(lblTitle);
            this.Controls.Add(lblBadge);
            y += 36;

            var lblSub = new Label
            {
                Text = "Escolha um padrão rápido ou personalize exatamente onde o programa, seus dados e anexos ficarão salvos.",
                ForeColor = textMuted,
                Location = new Point(24, y),
                Size = new Size(632, 22)
            };
            this.Controls.Add(lblSub);
            y += 30;

            // Preset buttons bar
            var presetCard = MakeCard(24, y, 632, 68);
            var lblPreset = new Label
            {
                Text = "Perfis rápidos de padronização de pastas:",
                ForeColor = textMuted,
                Font = new Font("Segoe UI", 8.5F, FontStyle.Bold),
                Location = new Point(14, 8),
                AutoSize = true
            };
            var btnStd = MakeButton("Padrão Windows (Recomendado)", bgInput, accent, new Point(14, 30), new Size(218, 28));
            var btnDocs = MakeButton("Dados em Documentos", bgInput, textPrimary, new Point(240, 30), new Size(185, 28));
            var btnPort = MakeButton("Pasta Única (C:\\CatHub)", bgInput, textPrimary, new Point(433, 30), new Size(185, 28));

            btnStd.Click += (s, e) => ApplyPreset(InstallerCore.BuildPresetStandard());
            btnDocs.Click += (s, e) => ApplyPreset(InstallerCore.BuildPresetDocuments());
            btnPort.Click += (s, e) => ApplyPreset(InstallerCore.BuildPresetPortable());

            presetCard.Controls.AddRange(new Control[] { lblPreset, btnStd, btnDocs, btnPort });
            this.Controls.Add(presetCard);
            y += 80;

            // Folder selection card
            var foldersCard = MakeCard(24, y, 632, 242);
            int fy = 12;
            txtInstallDir = AddFolderRow(foldersCard, ref fy, "Pasta de Instalação (Programa CatHub.exe)", initial.InstallDir, false);
            txtDataDir = AddFolderRow(foldersCard, ref fy, "Pasta de Dados (Banco SQLite, Notas, Flashcards)", initial.DataDir, false);
            txtUploadDir = AddFolderRow(foldersCard, ref fy, "Pasta de Uploads (PDFs, Imagens, Anexos)", initial.UploadDir, false);
            txtRuntimeDir = AddFolderRow(foldersCard, ref fy, "Pasta de Runtime / Cache Interno", initial.RuntimeDir, false);
            this.Controls.Add(foldersCard);
            y += 254;

            // Extra / Optional card
            var extraCard = MakeCard(24, y, 632, 168);
            int ey = 12;
            txtImportDir = AddFolderRow(extraCard, ref ey, "Importar dados de uma pasta anterior (opcional — não sobrescreve arquivos)", initial.ImportDataFrom, true);

            var lblTs = new Label { Text = "IP Tailscale (opcional)", ForeColor = textMuted, Font = new Font("Segoe UI", 8.5F), Location = new Point(14, ey), AutoSize = true };
            var lblPortal = new Label { Text = "URL do Portal Vercel (opcional)", ForeColor = textMuted, Font = new Font("Segoe UI", 8.5F), Location = new Point(236, ey), AutoSize = true };
            ey += 18;
            txtTailscaleIp = MakeTextBox(initial.TailscaleIp, new Point(14, ey), new Size(208, 25));
            txtPortalUrl = MakeTextBox(initial.PortalUrl, new Point(236, ey), new Size(382, 25));
            ey += 34;

            chkDesktop = MakeCheck("Atalho na Área de Trabalho", true, new Point(14, ey), 205);
            chkStartMenu = MakeCheck("Atalhos no Menu Iniciar", true, new Point(225, ey), 195);
            chkRegisterWin = MakeCheck("Registrar no Windows", true, new Point(425, ey), 195);

            extraCard.Controls.AddRange(new Control[] { lblTs, lblPortal, txtTailscaleIp, txtPortalUrl, chkDesktop, chkStartMenu, chkRegisterWin });
            this.Controls.Add(extraCard);
            y += 180;

            // Progress & actions
            progressBar = new ProgressBar
            {
                Location = new Point(24, y),
                Size = new Size(632, 16),
                Minimum = 0,
                Maximum = 100
            };
            this.Controls.Add(progressBar);
            y += 22;

            lblStatus = new Label
            {
                Text = "Pronto para instalar. As configurações serão salvas em cathub-paths.ini.",
                ForeColor = textMuted,
                Location = new Point(24, y),
                Size = new Size(440, 22)
            };
            chkLaunchAfter = MakeCheck("Abrir CatHub ao concluir", true, new Point(474, y - 2), 185);
            this.Controls.Add(lblStatus);
            this.Controls.Add(chkLaunchAfter);
            y += 30;

            btnInstall = MakeButton("Instalar CatHub", accent, Color.FromArgb(15, 23, 42), new Point(24, y), new Size(210, 42));
            btnInstall.Font = new Font("Segoe UI", 10F, FontStyle.Bold);
            btnInstall.Click += OnInstallClick;

            btnOpenFolder = MakeButton("Abrir pasta instalada", bgCard, textPrimary, new Point(246, y), new Size(175, 42));
            btnOpenFolder.Visible = false;
            btnOpenFolder.Click += (s, e) =>
            {
                if (!string.IsNullOrEmpty(installedDirPath) && Directory.Exists(installedDirPath))
                {
                    Process.Start("explorer.exe", installedDirPath);
                }
            };

            btnClose = MakeButton("Fechar", bgCard, textPrimary, new Point(536, y), new Size(120, 42));
            btnClose.Click += (s, e) => this.Close();

            this.Controls.AddRange(new Control[] { btnInstall, btnOpenFolder, btnClose });
        }

        private Panel MakeCard(int x, int y, int w, int h)
        {
            var p = new Panel
            {
                Location = new Point(x, y),
                Size = new Size(w, h),
                BackColor = bgCard
            };
            p.Paint += (s, e) =>
            {
                using (var pen = new Pen(borderCol))
                {
                    e.Graphics.DrawRectangle(pen, 0, 0, p.Width - 1, p.Height - 1);
                }
            };
            return p;
        }

        private TextBox MakeTextBox(string value, Point loc, Size size)
        {
            return new TextBox
            {
                Text = value ?? "",
                Location = loc,
                Size = size,
                BackColor = bgInput,
                ForeColor = textPrimary,
                BorderStyle = BorderStyle.FixedSingle
            };
        }

        private CheckBox MakeCheck(string text, bool isChecked, Point loc, int width)
        {
            return new CheckBox
            {
                Text = text,
                Checked = isChecked,
                ForeColor = textPrimary,
                Location = loc,
                Size = new Size(width, 22)
            };
        }

        private Button MakeButton(string text, Color back, Color fore, Point loc, Size size)
        {
            var btn = new Button
            {
                Text = text,
                BackColor = back,
                ForeColor = fore,
                FlatStyle = FlatStyle.Flat,
                Location = loc,
                Size = size,
                Cursor = Cursors.Hand
            };
            btn.FlatAppearance.BorderColor = borderCol;
            btn.FlatAppearance.BorderSize = 1;
            return btn;
        }

        private TextBox AddFolderRow(Panel parent, ref int y, string label, string initialValue, bool allowEmpty)
        {
            var lbl = new Label
            {
                Text = label,
                ForeColor = textMuted,
                Font = new Font("Segoe UI", 8.5F),
                Location = new Point(14, y),
                AutoSize = true
            };
            y += 18;

            var txt = MakeTextBox(initialValue, new Point(14, y), new Size(504, 25));
            var btn = MakeButton("Procurar...", bgInput, accent, new Point(526, y - 1), new Size(92, 26));
            btn.Click += (s, e) =>
            {
                using (var dlg = new FolderBrowserDialog())
                {
                    dlg.Description = label;
                    dlg.ShowNewFolderButton = !allowEmpty;
                    if (!string.IsNullOrWhiteSpace(txt.Text) && Directory.Exists(txt.Text))
                    {
                        dlg.SelectedPath = txt.Text;
                    }
                    if (dlg.ShowDialog(this) == DialogResult.OK)
                    {
                        txt.Text = dlg.SelectedPath;
                    }
                }
            };

            parent.Controls.Add(lbl);
            parent.Controls.Add(txt);
            parent.Controls.Add(btn);
            y += 37;
            return txt;
        }

        private void ApplyPreset(InstallConfig preset)
        {
            executableName = preset.ExecutableName;
            txtInstallDir.Text = preset.InstallDir;
            txtDataDir.Text = preset.DataDir;
            txtUploadDir.Text = preset.UploadDir;
            txtRuntimeDir.Text = preset.RuntimeDir;
            lblStatus.ForeColor = accent;
            lblStatus.Text = "Perfil aplicado! Você ainda pode ajustar qualquer pasta manualmente.";
        }

        private void UpdateProgress(int percent, string message)
        {
            if (this.InvokeRequired)
            {
                this.BeginInvoke(new Action<int, string>(UpdateProgress), percent, message);
                return;
            }
            progressBar.Value = Math.Max(0, Math.Min(100, percent));
            lblStatus.Text = message;
        }

        private async void OnInstallClick(object sender, EventArgs e)
        {
            if (installedDone)
            {
                LaunchInstalledApp();
                return;
            }

            var cfg = new InstallConfig
            {
                InstallDir = txtInstallDir.Text,
                ExecutableName = executableName,
                DataDir = txtDataDir.Text,
                UploadDir = txtUploadDir.Text,
                RuntimeDir = txtRuntimeDir.Text,
                ImportDataFrom = txtImportDir.Text,
                TailscaleIp = txtTailscaleIp.Text,
                PortalUrl = txtPortalUrl.Text,
                CreateDesktopShortcut = chkDesktop.Checked,
                CreateStartMenuShortcut = chkStartMenu.Checked,
                RegisterWindowsUninstall = chkRegisterWin.Checked
            };

            SetInputsEnabled(false);
            lblStatus.ForeColor = textMuted;

            try
            {
                await Task.Run(() => InstallerCore.RunInstall(cfg, UpdateProgress));
                installedDone = true;
                installedDirPath = cfg.InstallDir;
                installedExePath = InstallerCore.InstalledExecutable(cfg);

                lblStatus.ForeColor = accentGreen;
                lblStatus.Text = "CatHub instalado com sucesso em " + cfg.InstallDir;
                btnInstall.Text = "Abrir CatHub agora";
                btnInstall.BackColor = accentGreen;
                btnInstall.Enabled = true;
                btnOpenFolder.Visible = true;

                if (chkLaunchAfter.Checked)
                {
                    LaunchInstalledApp();
                }
            }
            catch (Exception ex)
            {
                lblStatus.ForeColor = accentRed;
                lblStatus.Text = "Falha: " + ex.Message;
                MessageBox.Show(ex.Message, "Erro na instalação do CatHub", MessageBoxButtons.OK, MessageBoxIcon.Error);
                SetInputsEnabled(true);
            }
        }

        private void SetInputsEnabled(bool enabled)
        {
            txtInstallDir.Enabled = enabled;
            txtDataDir.Enabled = enabled;
            txtUploadDir.Enabled = enabled;
            txtRuntimeDir.Enabled = enabled;
            txtImportDir.Enabled = enabled;
            txtTailscaleIp.Enabled = enabled;
            txtPortalUrl.Enabled = enabled;
            chkDesktop.Enabled = enabled;
            chkStartMenu.Enabled = enabled;
            chkRegisterWin.Enabled = enabled;
            btnInstall.Enabled = enabled;
        }

        private void LaunchInstalledApp()
        {
            try
            {
                if (!string.IsNullOrEmpty(installedExePath) && File.Exists(installedExePath))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = installedExePath,
                        WorkingDirectory = installedDirPath,
                        UseShellExecute = true
                    });
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Não foi possível abrir o CatHub automaticamente: " + ex.Message, "CatHub", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            bool silent = false;
            bool uninstall = false;
            bool checkPayload = false;
            bool removeData = false;
            bool relaunch = false;
            bool update = false;
            var cfg = InstallerCore.LoadExistingOrDefaultConfig();

            foreach (var raw in args ?? new string[0])
            {
                string arg = (raw ?? "").Trim();
                if (arg.Equals("--silent", StringComparison.OrdinalIgnoreCase)) silent = true;
                else if (arg.Equals("--uninstall", StringComparison.OrdinalIgnoreCase)) uninstall = true;
                else if (arg.Equals("--check-payload", StringComparison.OrdinalIgnoreCase)) checkPayload = true;
                else if (arg.Equals("--remove-data", StringComparison.OrdinalIgnoreCase)) removeData = true;
                else if (arg.Equals("--relaunch", StringComparison.OrdinalIgnoreCase)) relaunch = true;
                else if (arg.Equals("--update", StringComparison.OrdinalIgnoreCase)) update = true;
                else if (arg.Equals("--no-shortcuts", StringComparison.OrdinalIgnoreCase))
                {
                    cfg.CreateDesktopShortcut = false;
                    cfg.CreateStartMenuShortcut = false;
                }
                else if (arg.Equals("--no-registry", StringComparison.OrdinalIgnoreCase))
                {
                    cfg.RegisterWindowsUninstall = false;
                }
                else if (arg.StartsWith("--install-dir=", StringComparison.OrdinalIgnoreCase))
                    cfg.InstallDir = arg.Substring("--install-dir=".Length);
                else if (arg.StartsWith("--target-exe=", StringComparison.OrdinalIgnoreCase))
                {
                    string target = Path.GetFullPath(arg.Substring("--target-exe=".Length));
                    cfg.InstallDir = Path.GetDirectoryName(target);
                    cfg.ExecutableName = Path.GetFileName(target);
                }
                else if (arg.StartsWith("--data-dir=", StringComparison.OrdinalIgnoreCase))
                    cfg.DataDir = arg.Substring("--data-dir=".Length);
                else if (arg.StartsWith("--upload-dir=", StringComparison.OrdinalIgnoreCase))
                    cfg.UploadDir = arg.Substring("--upload-dir=".Length);
                else if (arg.StartsWith("--runtime-dir=", StringComparison.OrdinalIgnoreCase))
                    cfg.RuntimeDir = arg.Substring("--runtime-dir=".Length);
                else if (arg.StartsWith("--tailscale-ip=", StringComparison.OrdinalIgnoreCase))
                    cfg.TailscaleIp = arg.Substring("--tailscale-ip=".Length);
                else if (arg.StartsWith("--portal-url=", StringComparison.OrdinalIgnoreCase))
                    cfg.PortalUrl = arg.Substring("--portal-url=".Length);
            }

            if (checkPayload)
            {
                return InstallerCore.HasEmbeddedPayload() ? 0 : 2;
            }

            if (silent)
            {
                try
                {
                    if (uninstall)
                    {
                        InstallerCore.RunUninstall(cfg, removeData, (p, m) => { });
                    }
                    else
                    {
                        if (update) InstallerCore.WriteUpdateResult(cfg, "launching", "");
                        InstallerCore.RunInstall(cfg, (p, m) => { });
                        if (relaunch)
                        {
                            string exe = InstallerCore.InstalledExecutable(cfg);
                            if (File.Exists(exe))
                            {
                                Process.Start(new ProcessStartInfo
                                {
                                    FileName = exe,
                                    WorkingDirectory = cfg.InstallDir,
                                    UseShellExecute = true
                                });
                            }
                        }
                    }
                    return 0;
                }
                catch (Exception error)
                {
                    if (update)
                    {
                        try { InstallerCore.WriteUpdateResult(cfg, "error", error.Message); } catch { }
                    }
                    return 1;
                }
            }

            try { NativeMethods.SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm(uninstall));
            return 0;
        }
    }
}
