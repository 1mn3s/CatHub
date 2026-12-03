using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Exercises the same Job Object boundary as the desktop, without closing any
// installed CatHub or opening a window. The payload must survive closing the job.
class WindowsUpdateHarness
{
    [StructLayout(LayoutKind.Sequential)]
    struct Limits {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Counters { public ulong A, B, C, D, E, F; }
    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits {
        public Limits Basic;
        public Counters IO;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Startup {
        public uint Size;
        public string Reserved, Desktop, Title;
        public uint X, Y, Width, Height, Columns, Rows, Fill, Flags;
        public ushort Show, ReservedSize;
        public IntPtr ReservedData, Input, Output, Error;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr Process, Thread; public uint Id, ThreadId; }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcess(string app, StringBuilder command, IntPtr processAttributes,
        IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string directory,
        ref Startup startup, out ProcessInfo process);
    [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr handle, out uint code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    static int Main(string[] args) {
        if (args[0] == "payload") {
            Thread.Sleep(1200);
            File.WriteAllText(args[1], "survived");
            return 0;
        }
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        IntPtr info = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(ExtendedLimits)));
        ProcessInfo process = new ProcessInfo();
        try {
            ExtendedLimits limits = new ExtendedLimits();
            limits.Basic.Flags = 0x2000 | 0x0800; // KILL_ON_JOB_CLOSE | BREAKAWAY_OK
            Marshal.StructureToPtr(limits, info, false);
            if (!SetInformationJobObject(job, 9, info, (uint)Marshal.SizeOf(typeof(ExtendedLimits)))) return 10;
            string self = Assembly.GetExecutingAssembly().Location;
            var command = new StringBuilder("\"" + args[0] + "\" --launch-update \"" + self + "\" payload \"" + args[1] + "\"");
            Startup startup = new Startup(); startup.Size = (uint)Marshal.SizeOf(typeof(Startup));
            if (!CreateProcess(args[0], command, IntPtr.Zero, IntPtr.Zero, false,
                0x00000004 | 0x08000000, IntPtr.Zero, null, ref startup, out process)) return 11;
            if (!AssignProcessToJobObject(job, process.Process)) return 12;
            ResumeThread(process.Thread);
            if (WaitForSingleObject(process.Process, 15000) != 0) return 13;
            uint code;
            if (!GetExitCodeProcess(process.Process, out code) || code != 0) return 14;
            CloseHandle(job); job = IntPtr.Zero;
            for (int i = 0; i < 60 && !File.Exists(args[1]); i++) Thread.Sleep(100);
            return File.Exists(args[1]) ? 0 : 15;
        } finally {
            Marshal.FreeHGlobal(info);
            if (job != IntPtr.Zero) CloseHandle(job);
            if (process.Thread != IntPtr.Zero) CloseHandle(process.Thread);
            if (process.Process != IntPtr.Zero) CloseHandle(process.Process);
        }
    }
}
