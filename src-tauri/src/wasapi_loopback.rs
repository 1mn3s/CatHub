#![cfg(windows)]

use std::{
    io::{self, Write},
    ptr,
    slice,
    thread,
    time::Duration,
};
use windows::{
    core::{GUID, PCWSTR, PWSTR},
    Win32::{
        Devices::FunctionDiscovery::PKEY_Device_FriendlyName,
        Media::{
            Audio::{
                eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDevice,
                IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT,
                AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, DEVICE_STATE_ACTIVE,
                WAVEFORMATEX, WAVEFORMATEXTENSIBLE, WAVE_FORMAT_PCM,
            },
            KernelStreaming::{KSDATAFORMAT_SUBTYPE_PCM, WAVE_FORMAT_EXTENSIBLE},
            Multimedia::{KSDATAFORMAT_SUBTYPE_IEEE_FLOAT, WAVE_FORMAT_IEEE_FLOAT},
        },
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
            StructuredStorage::PropVariantToStringAlloc, CLSCTX_ALL, COINIT_MULTITHREADED,
            STGM_READ,
        },
    },
};

struct ComGuard;

impl ComGuard {
    fn init() -> Result<Self, String> {
        unsafe {
            let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
            if hr.is_err() {
                return Err(format!("CoInitializeEx falhou: {:?}", hr));
            }
        }
        Ok(Self)
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        unsafe {
            CoUninitialize();
        }
    }
}

fn json_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    for ch in input.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

unsafe fn pwstr_to_string_and_free(pwstr: PWSTR) -> String {
    if pwstr.is_null() {
        return String::new();
    }
    let s = pwstr.to_string().unwrap_or_default();
    CoTaskMemFree(Some(pwstr.0 as *const _));
    s
}

unsafe fn device_id(dev: &IMMDevice) -> String {
    match dev.GetId() {
        Ok(pw) => pwstr_to_string_and_free(pw),
        Err(_) => String::new(),
    }
}

unsafe fn device_friendly_name(dev: &IMMDevice) -> String {
    let Ok(store) = dev.OpenPropertyStore(STGM_READ) else {
        return String::new();
    };
    let Ok(prop) = store.GetValue(&PKEY_Device_FriendlyName) else {
        return String::new();
    };
    match PropVariantToStringAlloc(&prop) {
        Ok(pw) => pwstr_to_string_and_free(pw),
        Err(_) => String::new(),
    }
}

fn list_wasapi_render_devices() -> Result<String, String> {
    let _com = ComGuard::init()?;
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("IMMDeviceEnumerator falhou: {}", e))?;

        let default_id = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .ok()
            .map(|d| device_id(&d))
            .unwrap_or_default();

        let collection = enumerator
            .EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)
            .map_err(|e| format!("EnumAudioEndpoints falhou: {}", e))?;
        let count = collection
            .GetCount()
            .map_err(|e| format!("GetCount falhou: {}", e))?;

        let mut items = Vec::new();
        items.push(
            r#"{"id":"wasapi:default","label":"Áudio do sistema (Saída padrão · WASAPI Loopback)","kind":"monitor","isDefault":true}"#
                .to_string(),
        );

        for i in 0..count {
            let Ok(dev) = collection.Item(i) else {
                continue;
            };
            let id = device_id(&dev);
            if id.is_empty() {
                continue;
            }
            let name = device_friendly_name(&dev);
            let label = if name.is_empty() {
                format!("Saída WASAPI #{}", i + 1)
            } else {
                format!("{} (WASAPI Loopback)", name)
            };
            let is_default = !default_id.is_empty() && id == default_id;
            items.push(format!(
                r#"{{"id":"wasapi:{}","label":"{}","kind":"monitor","isDefault":{}}}"#,
                json_escape(&id),
                json_escape(&label),
                if is_default { "true" } else { "false" }
            ));
        }

        Ok(format!("[{}]", items.join(",")))
    }
}

fn detect_pcm_ffmpeg_format(fmt: *const WAVEFORMATEX) -> Result<(&'static str, u32, u16, usize), String> {
    unsafe {
        let wf = &*fmt;
        let sample_rate = wf.nSamplesPerSec;
        let channels = wf.nChannels;
        let bits = wf.wBitsPerSample;
        let block_align = wf.nBlockAlign as usize;
        let tag = wf.wFormatTag as u32;

        let is_float = if tag == WAVE_FORMAT_IEEE_FLOAT {
            true
        } else if tag == WAVE_FORMAT_EXTENSIBLE {
            let ext = &*(fmt as *const WAVEFORMATEXTENSIBLE);
            let sub: GUID = ptr::read_unaligned(ptr::addr_of!(ext.SubFormat));
            sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT
        } else {
            false
        };

        let is_pcm = if tag == WAVE_FORMAT_PCM {
            true
        } else if tag == WAVE_FORMAT_EXTENSIBLE {
            let ext = &*(fmt as *const WAVEFORMATEXTENSIBLE);
            let sub: GUID = ptr::read_unaligned(ptr::addr_of!(ext.SubFormat));
            sub == KSDATAFORMAT_SUBTYPE_PCM
        } else {
            false
        };

        let ffmpeg_fmt = if is_float && bits == 32 {
            "f32le"
        } else if is_pcm && bits == 16 {
            "s16le"
        } else if is_pcm && bits == 32 {
            "s32le"
        } else if is_pcm && bits == 24 {
            "s24le"
        } else {
            return Err(format!(
                "Formato WASAPI não suportado: tag={}, bits={}",
                tag, bits
            ));
        };

        if sample_rate == 0 || channels == 0 || block_align == 0 {
            return Err("Parâmetros de formato WASAPI inválidos".to_string());
        }

        Ok((ffmpeg_fmt, sample_rate, channels, block_align))
    }
}

fn run_wasapi_loopback_capture(requested_device: &str) -> Result<(), String> {
    let _com = ComGuard::init()?;
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("IMMDeviceEnumerator falhou: {}", e))?;

        let raw_id = requested_device
            .strip_prefix("wasapi:")
            .unwrap_or(requested_device)
            .trim();

        let device: IMMDevice = if raw_id.is_empty() || raw_id == "default" {
            enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|e| format!("GetDefaultAudioEndpoint falhou: {}", e))?
        } else {
            let wide: Vec<u16> = raw_id.encode_utf16().chain(std::iter::once(0)).collect();
            enumerator
                .GetDevice(PCWSTR(wide.as_ptr()))
                .or_else(|_| enumerator.GetDefaultAudioEndpoint(eRender, eConsole))
                .map_err(|e| format!("GetDevice WASAPI falhou: {}", e))?
        };

        let audio_client: IAudioClient = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("IAudioClient Activate falhou: {}", e))?;

        let mix_fmt = audio_client
            .GetMixFormat()
            .map_err(|e| format!("GetMixFormat falhou: {}", e))?;

        let fmt_info = detect_pcm_ffmpeg_format(mix_fmt);
        let (ffmpeg_fmt, sample_rate, channels, block_align) = match fmt_info {
            Ok(v) => v,
            Err(err) => {
                CoTaskMemFree(Some(mix_fmt as *const _));
                return Err(err);
            }
        };

        // 200 ms shared-mode loopback buffer (100-ns units)
        let buffer_duration_hns: i64 = 2_000_000;
        let init_res = audio_client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK,
            buffer_duration_hns,
            0,
            mix_fmt,
            None,
        );
        CoTaskMemFree(Some(mix_fmt as *const _));
        init_res.map_err(|e| format!("IAudioClient Initialize(LOOPBACK) falhou: {}", e))?;

        let capture_client: IAudioCaptureClient = audio_client
            .GetService()
            .map_err(|e| format!("GetService(IAudioCaptureClient) falhou: {}", e))?;

        audio_client
            .Start()
            .map_err(|e| format!("IAudioClient Start falhou: {}", e))?;

        // Emit format metadata on stderr so Node/FFmpeg configures raw PCM input accurately
        eprintln!(
            r#"CATHUB_WASAPI_FORMAT:{{"format":"{}","sampleRate":{},"channels":{}}}"#,
            ffmpeg_fmt, sample_rate, channels
        );
        let _ = io::stderr().flush();

        let mut stdout = io::stdout().lock();
        let mut silence_buf: Vec<u8> = Vec::new();
        // Silence chunk when no audio is playing on Windows (WASAPI loopback emits 0 packets during total silence)
        let idle_chunk_bytes = (sample_rate as usize / 50) * block_align; // 20 ms
        let idle_silence = vec![0u8; idle_chunk_bytes];

        loop {
            let mut packet_frames = capture_client.GetNextPacketSize().unwrap_or(0);
            if packet_frames == 0 {
                if stdout.write_all(&idle_silence).is_err() {
                    break;
                }
                let _ = stdout.flush();
                thread::sleep(Duration::from_millis(20));
                continue;
            }

            while packet_frames > 0 {
                let mut data_ptr: *mut u8 = ptr::null_mut();
                let mut frames_avail: u32 = 0;
                let mut flags: u32 = 0;

                if capture_client
                    .GetBuffer(&mut data_ptr, &mut frames_avail, &mut flags, None, None)
                    .is_err()
                {
                    break;
                }

                let byte_len = (frames_avail as usize) * block_align;
                let write_res = if (flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)) != 0
                    || data_ptr.is_null()
                {
                    if silence_buf.len() < byte_len {
                        silence_buf.resize(byte_len, 0);
                    }
                    stdout.write_all(&silence_buf[..byte_len])
                } else {
                    let bytes = slice::from_raw_parts(data_ptr, byte_len);
                    stdout.write_all(bytes)
                };

                let _ = capture_client.ReleaseBuffer(frames_avail);

                if write_res.is_err() {
                    let _ = audio_client.Stop();
                    return Ok(());
                }

                packet_frames = capture_client.GetNextPacketSize().unwrap_or(0);
            }
            let _ = stdout.flush();
            thread::sleep(Duration::from_millis(10));
        }

        let _ = audio_client.Stop();
        Ok(())
    }
}

pub fn handle_cli_if_requested() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        return;
    }
    if args[0] == "--cataudio-wasapi-list" {
        match list_wasapi_render_devices() {
            Ok(json) => {
                println!("{}", json);
                std::process::exit(0);
            }
            Err(err) => {
                eprintln!("{}", err);
                std::process::exit(1);
            }
        }
    }
    if args[0] == "--cataudio-wasapi-capture" {
        let mut device = "default".to_string();
        let mut i = 1;
        while i < args.len() {
            if args[i] == "--device" && i + 1 < args.len() {
                device = args[i + 1].clone();
                i += 2;
            } else {
                i += 1;
            }
        }
        if let Err(err) = run_wasapi_loopback_capture(&device) {
            eprintln!("{}", err);
            std::process::exit(1);
        }
        std::process::exit(0);
    }
}
