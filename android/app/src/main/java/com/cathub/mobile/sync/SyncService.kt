package com.cathub.mobile.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

class SyncService : Service() {
    private var server: SyncHttpServer? = null
    private var store: SyncStore? = null
    companion object {
        @Volatile var running = false
        @Volatile var message = "Servidor parado."
        const val PORT = 8787
        fun validHost(host: String): Boolean {
            val parts = host.split('.').map { it.toIntOrNull() ?: return false }
            return parts.size == 4 && parts.all { it in 0..255 } && parts[0] == 100 && parts[1] in 64..127
        }
    }
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "stop") { stopSelf(); return START_NOT_STICKY }
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("notes-sync", "Servidor de notas", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, SyncActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, SyncService::class.java).setAction("stop"), PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(this, "notes-sync")
            .setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("CatHub · servidor de notas")
            .setContentText("Aguardando sincronização manual pelo Tailscale.").setContentIntent(open)
            .setOngoing(true).addAction(0, "Parar", stop).build()
        ServiceCompat.startForeground(this, 42, notification,
            if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0)
        if (server != null) return START_NOT_STICKY
        try {
            val host = getSharedPreferences("notes_sync", MODE_PRIVATE).getString("host", "") ?: ""
            require(validHost(host)) { "Informe o IPv4 Tailscale deste celular (100.64–127.x.x)." }
            val password = SyncPassword(this)
            require(password.exists()) { "Defina a senha de sincronização." }
            val database = SyncStore(this).also { store = it }
            server = SyncHttpServer(host, PORT, database, password) { summary ->
                message = summary
                getSharedPreferences("notes_sync", MODE_PRIVATE).edit().putString("last_sync", summary).apply()
            }.also { it.start(30_000, false) }
            running = true
            message = "Ativo em http://$host:$PORT"
        } catch (e: Exception) {
            message = "Não foi possível iniciar. Confira se o Tailscale está conectado e se o IP pertence a este celular. ${e.message.orEmpty()}"
            stopSelf()
        }
        return START_NOT_STICKY
    }
    override fun onDestroy() {
        server?.stop(); server = null
        store?.close(); store = null
        if (running) message = "Servidor parado. As notas continuam guardadas neste celular."
        running = false
        super.onDestroy()
    }
}
