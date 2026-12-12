package expo.modules.anyvoheadgestures

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.acos
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

// ANYVO Kopfgesten — Android (Kopf-Sensor von Ohrhörern, ab Android 13).
//
// Ohrhörer mit Kopf-Tracking (z. B. Pixel Buds Pro) melden sich bei Android als
// «dynamischer» Sensor vom Typ HEAD_TRACKER (37). Android beschreibt diesen Sensor
// als «für die interne Nutzung des Systems» (Raumklang). Ob eine App ihn auf einem
// bestimmten Gerät sieht, zeigt erst der Gerätetest. Ist keiner da, meldet das Modul
// «nicht verbunden» und die App zeigt den Schalter gar nicht.
//
// Wie auf iOS: nur während einer offenen Rückfrage, nur drei Winkel relativ zur
// Kopfhaltung beim Start, ~20 Hz, nichts wird gespeichert. Keine Berechtigung nötig.
class AnyvoHeadGesturesModule : Module() {
  private companion object {
    const val TYPE_HEAD_TRACKER = 37            // Sensor.TYPE_HEAD_TRACKER (API 33)
    const val MIN_EMIT_INTERVAL_MS = 45L
  }

  private var sensorManager: SensorManager? = null
  private var thread: HandlerThread? = null
  private var handler: Handler? = null
  private var listener: SensorEventListener? = null
  private var dynamicCallback: SensorManager.DynamicSensorCallback? = null

  // Kopfhaltung beim Start als Quaternion (w, x, y, z).
  private var reference: DoubleArray? = null
  private var lastDiscontinuity: Float? = null
  private var lastEmitMs = 0L

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun sensors(): SensorManager? {
    if (sensorManager == null) sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    return sensorManager
  }

  private fun headTracker(): Sensor? {
    if (Build.VERSION.SDK_INT < 33) return null
    return try {
      sensors()?.getDynamicSensorList(TYPE_HEAD_TRACKER)?.firstOrNull()
    } catch (e: Exception) {
      null
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AnyvoHeadGestures")

    Events("onHeadMotion", "onHeadphoneConnection")

    Function("isAvailable") {
      Build.VERSION.SDK_INT >= 33 && (sensors()?.isDynamicSensorDiscoverySupported == true)
    }

    // Android fragt für diesen Sensor nicht nach einer Erlaubnis.
    Function("getAuthorizationStatus") { "authorized" }

    Function("getConnected") {
      headTracker() != null
    }

    Function("watchConnection") { on: Boolean ->
      val sm = sensors() ?: return@Function
      if (on && dynamicCallback == null && Build.VERSION.SDK_INT >= 33) {
        val cb = object : SensorManager.DynamicSensorCallback() {
          override fun onDynamicSensorConnected(sensor: Sensor) {
            if (sensor.type == TYPE_HEAD_TRACKER) sendEvent("onHeadphoneConnection", mapOf("connected" to true))
          }
          override fun onDynamicSensorDisconnected(sensor: Sensor) {
            if (sensor.type == TYPE_HEAD_TRACKER) sendEvent("onHeadphoneConnection", mapOf("connected" to (headTracker() != null)))
          }
        }
        dynamicCallback = cb
        sm.registerDynamicSensorCallback(cb)
      } else if (!on) {
        dynamicCallback?.let { sm.unregisterDynamicSensorCallback(it) }
        dynamicCallback = null
      }
    }

    AsyncFunction("requestAccess") { "authorized" }

    AsyncFunction("start") {
      startStreaming()
    }

    AsyncFunction("stop") {
      stopStreaming()
    }

    OnDestroy {
      stopStreaming()
      dynamicCallback?.let { cb -> sensorManager?.unregisterDynamicSensorCallback(cb) }
      dynamicCallback = null
    }
  }

  private fun startStreaming(): Boolean {
    if (listener != null) return true
    val sm = sensors() ?: return false
    val sensor = headTracker() ?: return false
    val t = HandlerThread("anyvo-head-gestures").also { it.start() }
    val h = Handler(t.looper)
    reference = null
    lastDiscontinuity = null
    lastEmitMs = 0L
    val l = object : SensorEventListener {
      override fun onSensorChanged(event: SensorEvent) = onHeadEvent(event)
      override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
    }
    val ok = sm.registerListener(l, sensor, SensorManager.SENSOR_DELAY_GAME, h)
    if (!ok) {
      t.quitSafely()
      return false
    }
    thread = t
    handler = h
    listener = l
    return true
  }

  private fun stopStreaming() {
    listener?.let { sensorManager?.unregisterListener(it) }
    listener = null
    thread?.quitSafely()
    thread = null
    handler = null
    reference = null
  }

  private fun onHeadEvent(event: SensorEvent) {
    val v = event.values
    if (v.size < 3) return
    // values[6] = Zähler, der springt, wenn der Sensor seinen Bezug neu setzt → neu nullen.
    if (v.size >= 7) {
      val d = v[6]
      if (lastDiscontinuity != null && lastDiscontinuity != d) reference = null
      lastDiscontinuity = d
    }
    val q = quatFromRotationVector(v[0].toDouble(), v[1].toDouble(), v[2].toDouble())
    val ref = reference
    val now = System.currentTimeMillis()
    if (ref == null) {
      reference = q
      lastEmitMs = now
      sendEvent("onHeadMotion", mapOf("t" to now.toDouble(), "pitch" to 0.0, "yaw" to 0.0, "roll" to 0.0))
      return
    }
    if (now - lastEmitMs < MIN_EMIT_INTERVAL_MS) return
    lastEmitMs = now
    // Drehung seit dem Start, ausgedrückt im Kopf-Koordinatensystem beim Start.
    val rel = quatMultiply(quatConjugate(ref), q)
    val r = rotationVectorFromQuat(rel)
    // Kopf-Achsen laut Android-Head-Tracker-Protokoll: X = zum rechten Ohr,
    // Y = nach vorne (Nase), Z = nach oben. Nicken = um X, Drehen = um Z, Neigen = um Y.
    sendEvent("onHeadMotion", mapOf("t" to now.toDouble(), "pitch" to r[0], "yaw" to r[2], "roll" to r[1]))
  }

  private fun quatFromRotationVector(x: Double, y: Double, z: Double): DoubleArray {
    val angle = sqrt(x * x + y * y + z * z)
    if (angle < 1e-9) return doubleArrayOf(1.0, 0.0, 0.0, 0.0)
    val s = sin(angle / 2) / angle
    return doubleArrayOf(cos(angle / 2), x * s, y * s, z * s)
  }

  private fun quatConjugate(q: DoubleArray) = doubleArrayOf(q[0], -q[1], -q[2], -q[3])

  private fun quatMultiply(a: DoubleArray, b: DoubleArray) = doubleArrayOf(
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  )

  private fun rotationVectorFromQuat(qIn: DoubleArray): DoubleArray {
    // Kürzeste Drehung wählen (w ≥ 0).
    val q = if (qIn[0] < 0) doubleArrayOf(-qIn[0], -qIn[1], -qIn[2], -qIn[3]) else qIn
    val w = q[0].coerceIn(-1.0, 1.0)
    val angle = 2 * acos(w)
    val s = sqrt(1 - w * w)
    if (s < 1e-9) return doubleArrayOf(0.0, 0.0, 0.0)
    return doubleArrayOf(q[1] / s * angle, q[2] / s * angle, q[3] / s * angle)
  }
}
