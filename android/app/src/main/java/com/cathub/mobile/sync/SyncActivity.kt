package com.cathub.mobile.sync

import android.Manifest
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.cathub.mobile.MainActivity
import java.net.NetworkInterface
import java.util.concurrent.Executors

class SyncActivity : AppCompatActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences("notes_sync", MODE_PRIVATE) }
    private lateinit var layout: LinearLayout
    private lateinit var status: TextView
    private lateinit var host: EditText
    private lateinit var serverPassword: EditText
    private lateinit var remote: EditText
    private lateinit var remotePassword: EditText
    private val buttons = mutableListOf<Button>()
    private var busy = false
    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }
    private val export = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) work {
            contentResolver.openOutputStream(uri)?.bufferedWriter(Charsets.UTF_8)?.use {
                SyncStore.shared(this).writeBackupTo(it)
            } ?: error("Não foi possível gravar o backup.")
            "Backup de notas e histórico exportado."
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(12, 15, 23))
            val padding = (20 * resources.displayMetrics.density).toInt()
            setPadding(padding, padding, padding, padding)
        }
        val scroll = ScrollView(this).apply { addView(layout) }
        setContentView(scroll)
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false; isAppearanceLightNavigationBars = false
        }
        text("CatHub · Sincronizador de notas", 24f)
        text("Escolha onde fica o servidor. Somente notas e links são trocados quando você pede para sincronizar. Imagens, vídeos, PDFs e documentos ficam fora do envio. O servidor precisa estar ativo e com o Tailscale conectado.")
        status = text("Carregando…")
        text("Este celular como servidor", 20f)
        host = field("IPv4 Tailscale deste celular", prefs.getString("host", "").orEmpty().ifBlank { detectHost() })
        serverPassword = field(if (SyncPassword(this).exists()) "Senha já definida; deixe vazio para manter" else "Defina a senha de sincronização", secret = true)
        button("Ativar servidor neste celular") {
            val address = host.text.toString().trim()
            if (!SyncService.validHost(address)) { status.text = "Informe o IPv4 Tailscale deste celular (100.64–127.x.x)."; return@button }
            if (SyncService.running) { status.text = "Pare o servidor antes de mudar IP ou senha."; return@button }
            val password = serverPassword.text.toString()
            work {
                if (password.isNotEmpty()) {
                    val pwdStore = SyncPassword(this)
                    val hasVault = SyncStore.shared(this).hasVaultItems()
                    if (hasVault && pwdStore.exists() && !pwdStore.verify(password)) {
                        error("Este celular guarda notas criptografadas do cofre com a senha atual. Mantenha a mesma senha mestra.")
                    }
                    pwdStore.set(password)
                }
                require(SyncPassword(this).exists()) { "Defina uma senha com pelo menos 4 caracteres." }
                prefs.edit().putString("host", address).commit()
                runOnUiThread {
                    serverPassword.text.clear()
                    if (Build.VERSION.SDK_INT >= 33) notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
                    try { ContextCompat.startForegroundService(this, Intent(this, SyncService::class.java)) }
                    catch (e: Exception) { status.text = "Falha ao iniciar: ${e.message}" }
                    status.postDelayed({ refresh() }, 600)
                }
                "Iniciando servidor…"
            }
        }
        button("Parar servidor") {
            stopService(Intent(this, SyncService::class.java))
            status.postDelayed({ refresh() }, 200)
        }
        text("Nos computadores: Configurações → Sincronização → Cliente. Informe http://IP-DO-CELULAR:8787 e a mesma senha (ou a senha mestra do cofre no modo E2E). Depois clique em Sincronizar agora.")
        button("Copiar endereço deste servidor") {
            val clipboard = getSystemService(android.content.ClipboardManager::class.java)
            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("CatHub", "http://${host.text.toString().trim()}:${SyncService.PORT}"))
            status.text = "Endereço copiado."
        }
        button("Abrir Tailscale") {
            val intent = packageManager.getLaunchIntentForPackage("com.tailscale.ipn")
            if (intent != null) startActivity(intent) else status.text = "Instale e conecte o aplicativo Tailscale neste celular."
        }
        text("Usar outro servidor", 20f)
        text("Para mudar a central, ative o modo Servidor no outro dispositivo e faça uma sincronização aqui para levar a cópia do celular. Depois aponte os computadores para o novo endereço. As notas locais são mantidas.")
        remote = field("URL do outro servidor", prefs.getString("remote", "").orEmpty())
        remotePassword = field("Senha de sincronização do outro servidor", secret = true)
        button("Sincronizar agora com esse servidor") {
            val url = remote.text.toString().trim()
            val password = remotePassword.text.toString()
            if (SyncService.running) { status.text = "Pare o servidor deste celular antes de transferir para outro servidor."; return@button }
            work {
                require(password.isNotEmpty()) { "Informe a senha do outro servidor." }
                val clean = SyncClient.normalize(url)
                val result = SyncClient.sync(SyncStore.shared(this), clean, password)
                prefs.edit().putString("remote", clean).putString("last_sync", result).apply()
                runOnUiThread { remotePassword.text.clear() }
                result
            }
        }
        button("Exportar backup das notas e histórico") { export.launch("cathub-notas.json") }
        text("Abrir o aplicativo", 20f)
        text("O sincronizador guarda as notas para os outros dispositivos. Para editar pelo APK, abra o CatHub conectado a um servidor completo.")
        button("Abrir CatHub em um servidor remoto") { startActivity(Intent(this, MainActivity::class.java)) }
        refresh()
    }
    override fun onResume() { super.onResume(); if (::status.isInitialized && !busy) refresh() }
    private fun detectHost(): String = try {
        NetworkInterface.getNetworkInterfaces().toList().flatMap { it.inetAddresses.toList() }
            .map { it.hostAddress.orEmpty() }.firstOrNull { SyncService.validHost(it) }.orEmpty()
    } catch (_: Exception) { "" }
    private fun text(value: String, size: Float = 16f): TextView = TextView(this).apply {
        text = value; textSize = size; setTextColor(Color.rgb(238, 242, 255)); setPadding(0, 12, 0, 12); this@SyncActivity.layout.addView(this)
    }
    private fun field(hintText: String, value: String = "", secret: Boolean = false): EditText = EditText(this).apply {
        hint = hintText; setText(value); setSingleLine(true)
        setTextColor(Color.rgb(238, 242, 255)); setHintTextColor(Color.rgb(152, 164, 194))
        inputType = if (secret) InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        this@SyncActivity.layout.addView(this)
    }
    private fun button(label: String, action: () -> Unit) {
        val button = Button(this).apply { text = label; isAllCaps = false; setOnClickListener { action() } }
        buttons.add(button); layout.addView(button)
    }
    private fun refresh() {
        val count = SyncStore.shared(this).count()
        status.text = "${SyncService.message}\n$count notas guardadas no celular.\n${prefs.getString("last_sync", "Nenhuma sincronização recebida ainda.")}"
        status.setTextColor(if (SyncService.running) Color.rgb(60, 180, 130) else Color.rgb(150, 150, 160))
    }
    private fun work(task: () -> String) {
        if (busy) return
        busy = true; buttons.forEach { it.isEnabled = false }; status.text = "Aguarde…"
        worker.execute {
            val result = try { task() } catch (e: Exception) { "Falha: ${e.message ?: "verifique a conexão e tente novamente"}" }
            runOnUiThread {
                busy = false
                if (!isDestroyed) { buttons.forEach { it.isEnabled = true }; status.text = result }
            }
        }
    }
    override fun onDestroy() { worker.shutdown(); super.onDestroy() }
}
