package expo.modules.anyvosessionactivity

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class SessionActivityStartInput : Record {
  @Field var kind: String = ""
  @Field var sessionKey: String = ""
  @Field var deepLinkUrl: String = ""
  @Field var channelName: String = ""
}

class SessionActivityContentInput : Record {
  @Field var title: String = ""
  @Field var value: String = ""
  @Field var unit: String = ""
  @Field var side: String = ""
  @Field var detail: String = ""
  @Field var chip: String = ""
  @Field var elapsedS: Double = 0.0
  @Field var elapsedText: String = ""
  @Field var paused: Boolean = false
  @Field var pausedLabel: String = ""
  @Field var progress: Double = -1.0
  @Field var progressStart: String = ""
  @Field var progressEnd: String = ""
  @Field var points: List<Double> = emptyList()
}

// ANYVO: Android-16-«Live Update» für Zughund-Lauf, Fährte legen und Fährte suchen.
//
// Eine laufende, beförderte Benachrichtigung (Chip oben in der Statusleiste, ausgeklappt mit
// Fortschrittsbalken). Nur Anzeige: kein GPS, kein Speichern, keine Steuerung der Aufnahme.
// Ältere Android-Versionen oder abgeschaltete Live Updates: isSupported() = false, die App
// bleibt bei der bisherigen Anzeige.
class AnyvoSessionActivityModule : Module() {
  private companion object {
    const val CHANNEL_ID = "anyvo-live-session"
    const val SCALE = 1000
    const val MINT = 0xFF15E6C3.toInt()
    const val BLUE = 0xFF3B82F6.toInt()
    val KINDS = mapOf("lauf" to 7101, "legen" to 7102, "suche" to 7103)
  }

  private val starts = mutableMapOf<String, SessionActivityStartInput>()

  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  private fun manager(): NotificationManager? =
    context?.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager

  override fun definition() = ModuleDefinition {
    Name("AnyvoSessionActivity")

    Function("isSupported") { supported() }

    Function("hasCameraUsage") {
      val ctx = context ?: return@Function false
      try {
        val info = ctx.packageManager.getPackageInfo(ctx.packageName, PackageManager.GET_PERMISSIONS)
        info.requestedPermissions?.contains(Manifest.permission.CAMERA) == true
      } catch (e: Exception) {
        false
      }
    }

    Function("start") { input: SessionActivityStartInput, content: SessionActivityContentInput ->
      if (!supported() || input.sessionKey.isEmpty() || !KINDS.containsKey(input.kind)) return@Function null
      starts[input.kind] = input
      if (post(input, content)) input.kind else null
    }

    AsyncFunction("update") { id: String, content: SessionActivityContentInput ->
      val input = starts[id] ?: return@AsyncFunction false
      if (!supported()) return@AsyncFunction false
      post(input, content)
    }

    AsyncFunction("end") { id: String ->
      val notificationId = KINDS[id] ?: return@AsyncFunction false
      starts.remove(id)
      try {
        manager()?.cancel(notificationId)
        true
      } catch (e: Exception) {
        false
      }
    }
  }

  private fun supported(): Boolean {
    if (Build.VERSION.SDK_INT < 36) return false
    val nm = manager() ?: return false
    return try {
      nm.areNotificationsEnabled() && nm.canPostPromotedNotifications()
    } catch (e: Throwable) {
      false
    }
  }

  private fun ensureChannel(nm: NotificationManager, name: String) {
    val label = name.ifBlank { "ANYVO live" }
    val existing = nm.getNotificationChannel(CHANNEL_ID)
    if (existing != null && existing.name == label) return
    // LOW: still, ohne Ton und Vibration. Live Updates verlangen nur «nicht MIN».
    val channel = NotificationChannel(CHANNEL_ID, label, NotificationManager.IMPORTANCE_LOW).apply {
      setShowBadge(false)
      enableVibration(false)
      setSound(null, null)
    }
    nm.createNotificationChannel(channel)
  }

  private fun post(input: SessionActivityStartInput, c: SessionActivityContentInput): Boolean {
    if (Build.VERSION.SDK_INT < 36) return false
    val ctx = context ?: return false
    val nm = manager() ?: return false
    val notificationId = KINDS[input.kind] ?: return false
    return try {
      ensureChannel(nm, input.channelName)
      nm.notify(notificationId, build(ctx, input, c))
      true
    } catch (e: Exception) {
      false
    }
  }

  private fun openIntent(ctx: Context, deepLink: String): PendingIntent? {
    val intent = if (deepLink.isNotEmpty()) {
      Intent(Intent.ACTION_VIEW, Uri.parse(deepLink)).setPackage(ctx.packageName)
    } else {
      ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
    } ?: return null
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(
      ctx, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun build(ctx: Context, input: SessionActivityStartInput, c: SessionActivityContentInput): Notification {
    val line = listOf(
      listOf(c.value, c.unit).filter { it.isNotBlank() }.joinToString(" "),
      if (c.paused) "${c.pausedLabel} · ${c.elapsedText}" else c.side,
      c.detail
    ).filter { it.isNotBlank() }.joinToString(" · ")

    val b = Notification.Builder(ctx, CHANNEL_ID)
      .setSmallIcon(R.drawable.anyvo_session_ic)
      .setColor(MINT)
      .setContentTitle(c.title)
      .setContentText(line)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_WORKOUT)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setRequestPromotedOngoing(true)

    if (c.chip.isNotBlank()) b.setShortCriticalText(c.chip)
    openIntent(ctx, input.deepLinkUrl)?.let { b.setContentIntent(it) }

    if (!c.paused) {
      // Uhr läuft im System weiter, auch zwischen den gedrosselten Updates.
      b.setWhen(System.currentTimeMillis() - (c.elapsedS * 1000).toLong())
        .setUsesChronometer(true)
        .setShowWhen(true)
    } else {
      b.setUsesChronometer(false).setShowWhen(false)
    }

    if (c.progress >= 0) {
      val progress = (c.progress.coerceIn(0.0, 1.0) * SCALE).toInt()
      val style = Notification.ProgressStyle()
        .setStyledByProgress(true)
        .setProgressSegments(listOf(Notification.ProgressStyle.Segment(SCALE).setColor(BLUE)))
        .setProgressPoints(
          c.points.take(20).map {
            Notification.ProgressStyle.Point((it.coerceIn(0.0, 1.0) * SCALE).toInt().coerceIn(1, SCALE - 1))
              .setColor(if (it <= c.progress) MINT else Color.WHITE)
          }
        )
        .setProgress(progress)
      b.setStyle(style)
      val sub = listOf(c.progressStart, c.progressEnd).filter { it.isNotBlank() }.joinToString(" → ")
      if (sub.isNotBlank()) b.setSubText(sub)
    } else {
      b.setStyle(Notification.BigTextStyle().bigText(line))
    }
    return b.build()
  }
}
