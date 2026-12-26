package org.legeneral.pas

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.SleepSegmentRequest
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import java.time.LocalDate
import java.time.Instant
import kotlinx.coroutines.CancellationException
import java.time.ZoneId

/**
 * Application compagnon minimale : lit les pas et la dernière nuit dans Health Connect
 * (permissions distinctes) et les envoie vers le compte Firebase
 * de l'utilisateur. Interface construite en code : aucun fichier de layout.
 */
class MainActivity : ComponentActivity() {

    private val readSteps = HealthPermission.getReadPermission(StepsRecord::class)

    private val readSleep = HealthPermission.getReadPermission(SleepSessionRecord::class)
    private var requestedSleep = false
    private var requestedAuto = false
    private var foregroundSleepJob: Job? = null

    private val permissionLauncher = registerForActivityResult(
        PermissionController.createRequestPermissionResultContract(),
    ) { granted ->
        if (requestedAuto) {
            requestedAuto = false
            if (readSleep in granted && HealthSleepReader.readBackground in granted) {
                show("Synchronisation automatique activée. La prochaine nuit disponible sera importée.")
            } else {
                show(if (readSleep in granted) "Lecture du sommeil autorisée. Reprise automatique à l’ouverture du compagnon ; l’arrière-plan nécessite une autre autorisation."
                    else "Lecture du sommeil non autorisée. La détection Google reste possible si vous l’activez.")
            }
            AutoSleep.trigger(this)
            refreshUi()
            resumeAutoSleep()
            return@registerForActivityResult
        }
        val requested = if (requestedSleep) readSleep else readSteps
        if (requested in granted) {
            if (requestedSleep) syncSleep()
            else show("Autorisation accordée. Vous pouvez synchroniser les pas.")
        } else show("Autorisation non accordée. Vous pouvez la modifier dans les réglages Santé Connect.")
        refreshUi()
    }

    private lateinit var status: TextView
    private lateinit var who: TextView
    private lateinit var loginBox: LinearLayout
    private lateinit var email: EditText
    private lateinit var password: EditText
    private lateinit var btnLogin: Button
    private lateinit var btnPermission: Button
    private lateinit var btnSettings: Button
    private lateinit var btnSync: Button
    private lateinit var btnSleep: Button
    private lateinit var btnAuto: Button
    private lateinit var btnAutoPermissions: Button
    private lateinit var autoState: TextView
    private lateinit var btnDetect: Button
    private lateinit var btnStopDetect: Button
    private lateinit var detectState: TextView
    private val activityPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) enableGoogleSleep() else show("Autorisation activité physique non accordée. Santé Connect reste disponible.")
    }
    private lateinit var btnStepsOptions: Button
    private lateinit var stepsBox: LinearLayout
    private var stepsExpanded = false
    private lateinit var btnLogout: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
        refreshUi()
    }

    override fun onResume() {
        super.onResume()
        refreshUi()
        resumeAutoSleep()
    }

    override fun onPause() {
        foregroundSleepJob?.cancel()
        foregroundSleepJob = null
        super.onPause()
    }

    private fun resumeAutoSleep() {
        if (!AutoSleep.enabled(this) || foregroundSleepJob?.isActive == true) return
        val generation = AutoSleep.generation(this)
        foregroundSleepJob = lifecycleScope.launch {
            // Lifecycle is RESUMED after the Activity's onResume has completed.
            // Wait until that point, and cancel on pause instead of reading in the background.
            lifecycle.currentStateFlow.first { it.isAtLeast(Lifecycle.State.RESUMED) }
            SleepAutoSync.run(this@MainActivity, generation, false) {
                withContext(Dispatchers.Main.immediate) { lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) }
            }
            if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) refreshUi()
        }
    }

    // ── Interface ────────────────────────────────────────────────────
    private fun buildUi() {
        val pad = (16 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad * 2, pad, pad)
        }
        fun btn(label: String, onClick: () -> Unit) = Button(this).apply {
            text = label
            setOnClickListener { onClick() }
        }
        root.addView(TextView(this).apply { text = "Le Général"; textSize = 26f })
        root.addView(TextView(this).apply {
            text = "Sommeil · Android"
            textSize = 18f
            setPadding(0, pad, 0, 0)
        })
        root.addView(TextView(this).apply {
            text = "Importez votre nuit depuis Santé Connect ou utilisez la détection Google sans montre. Les pas sont indépendants."
            setPadding(0, 0, 0, pad)
        })
        who = TextView(this).apply { textSize = 14f }
        root.addView(who)

        loginBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        email = EditText(this).apply {
            hint = "Email du compte Le Général"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
        }
        password = EditText(this).apply {
            hint = "Mot de passe"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        btnLogin = btn("Se connecter") { doLogin() }
        loginBox.addView(email); loginBox.addView(password); loginBox.addView(btnLogin)
        root.addView(loginBox)

        root.addView(TextView(this).apply {
            text = "Avec ton accord, envoie automatiquement la nuit terminée (durée, horaires et phases disponibles) vers ton compte Le Général. Pas, sons et données cardiaques ne sont pas envoyés automatiquement."
            textSize = 14f
        })
        btnAuto = btn("Activer la synchronisation automatique") { toggleAutoSleep() }
        root.addView(btnAuto)
        btnAutoPermissions = btn("Autoriser Santé Connect en arrière-plan") { requestAutoPermission() }
        root.addView(btnAutoPermissions)
        autoState = TextView(this).apply { textSize = 14f; setPadding(0, pad/2, 0, pad/2) }
        root.addView(autoState)
        btnSleep = btn("Synchroniser ma nuit") { syncSleep() }
        root.addView(btnSleep)
        btnDetect = btn("Activer la détection sans montre (Google)") { requestGoogleSleep() }
        root.addView(btnDetect)
        detectState = TextView(this).apply { textSize = 14f; setPadding(0, pad/2, 0, pad/2) }
        root.addView(detectState)
        btnStopDetect = btn("Désactiver la détection et effacer le résultat local") { stopGoogleSleep() }
        root.addView(btnStopDetect)
        status = TextView(this).apply { textSize = 15f; setPadding(0, pad, 0, pad) }
        status.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        root.addView(status)

        btnStepsOptions = btn("Pas (facultatif) ▾") {
            stepsExpanded = !stepsExpanded
            stepsBox.visibility = if (stepsExpanded) View.VISIBLE else View.GONE
            btnStepsOptions.text = if (stepsExpanded) "Masquer les pas ▴" else "Pas (facultatif) ▾"
        }
        root.addView(btnStepsOptions)
        btnPermission = btn("Autoriser la lecture des pas") { requestPermission() }
        btnSync = btn("Synchroniser mes pas") { syncNow() }
        stepsBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(btnPermission)
            addView(btnSync)
        }
        root.addView(stepsBox)
        btnSettings = btn("Ouvrir les réglages Santé Connect") { openHealthConnectSettings() }
        btnLogout = btn("Se déconnecter") { doLogout() }
        root.addView(btnSettings)
        root.addView(btnLogout)

        setContentView(ScrollView(this).apply { addView(root) })
    }

    private fun show(msg: String) { status.text = msg }

    private fun setBusy(busy: Boolean) {
        listOf(btnLogin, btnPermission, btnSync, btnSleep, btnAuto, btnAutoPermissions, btnDetect, btnStopDetect, btnStepsOptions, btnLogout).forEach { it.isEnabled = !busy }
    }

    /** Affiche seulement les boutons utiles à l'état courant. */
    private fun refreshUi() {
        val signedIn = Auth.isSignedIn(this)
        loginBox.visibility = if (signedIn) View.GONE else View.VISIBLE
        who.text = if (signedIn) "Compte : ${Auth.email(this)}" else "Non connecté"
        btnLogout.visibility = if (signedIn) View.VISIBLE else View.GONE
        btnSync.visibility = View.GONE
        btnSleep.visibility = View.GONE
        btnAuto.visibility = if (signedIn) View.VISIBLE else View.GONE
        autoState.visibility = btnAuto.visibility
        btnAutoPermissions.visibility = View.GONE
        val auto = AutoSleep.enabled(this)
        btnAuto.text = if (auto) "Désactiver la synchronisation automatique" else "Activer la synchronisation automatique"
        autoState.text = if (auto) {
            val latest = AutoSleep.lastDay(this)?.let { "\nDernière nuit confirmée : $it." } ?: ""
            "Synchronisation automatique active. " + (AutoSleep.status(this) ?: "En attente de données.") + latest
        } else "Synchronisation automatique désactivée."
        if (auto) AutoSleep.schedule(this)
        btnPermission.visibility = View.GONE
        btnSettings.visibility = View.GONE
        btnStepsOptions.visibility = View.GONE
        stepsBox.visibility = View.GONE
        btnDetect.visibility = if (signedIn && Build.VERSION.SDK_INT >= 29) View.VISIBLE else View.GONE
        detectState.visibility = btnDetect.visibility
        btnStopDetect.visibility = if (signedIn && GoogleSleep.prefs(this).getString("owner", null) == Auth.uid(this)) View.VISIBLE else View.GONE
        if (signedIn) {
            btnSleep.visibility = View.VISIBLE
            val detected = GoogleSleep.latest(this, Instant.now(), ZoneId.systemDefault())
            detectState.text = if (detected != null) ("Nuit Google estimée : ${detected.minutes / 60} h %02d. " +
                if (auto) "Import automatique selon disponibilité." else "Appuyez sur Synchroniser ma nuit pour l’importer.").format(detected.minutes % 60)
                else if (GoogleSleep.allowed(this) && GoogleSleep.prefs(this).getString("owner", null) == Auth.uid(this)) { if (auto) "Détection activée : en attente d’une nuit." else "Détection activée : en attente d'une nuit. Aucun envoi automatique." }
                else "Option facultative : le téléphone estime la nuit. Aucune mesure des phases par cette source."
        }


        when (HealthConnectClient.getSdkStatus(this)) {
            HealthConnectClient.SDK_UNAVAILABLE -> {
                if (!signedIn) show("Connectez-vous pour synchroniser une nuit.")
                return
            }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                if (!signedIn) show("Santé Connect doit être mis à jour. La détection Google reste possible après connexion.")
                btnSettings.visibility = View.VISIBLE
                btnSettings.text = "Ouvrir Health Connect dans le Play Store"
                btnSettings.setOnClickListener { openStore() }
                return
            }
        }
        if (!signedIn) return
        btnSleep.visibility = View.VISIBLE
        btnStepsOptions.visibility = View.VISIBLE
        stepsBox.visibility = if (stepsExpanded) View.VISIBLE else View.GONE
        btnSettings.visibility = View.VISIBLE
        btnSettings.text = "Ouvrir les réglages Santé Connect"
        btnSettings.setOnClickListener { openHealthConnectSettings() }
        lifecycleScope.launch {
            val granted = try {
                HealthConnectClient.getOrCreate(this@MainActivity).permissionController.getGrantedPermissions()
            } catch (e: Exception) { emptySet() }
            if (!Auth.isSignedIn(this@MainActivity)) return@launch
            if (AutoSleep.enabled(this@MainActivity)) {
                val background = try { HealthSleepReader.backgroundAvailable(this@MainActivity) } catch (_: Exception) { false }
                btnAutoPermissions.text = if (background) "Autoriser Santé Connect en arrière-plan" else "Autoriser la lecture du sommeil"
                btnAutoPermissions.visibility = if (readSleep !in granted || background && HealthSleepReader.readBackground !in granted) View.VISIBLE else View.GONE
            }
            if (readSteps in granted) {
                btnSync.visibility = View.VISIBLE
            } else {
                btnPermission.visibility = View.VISIBLE
            }
        }
    }

    // ── Actions ──────────────────────────────────────────────────────
    private fun doLogin() {
        val e = email.text.toString(); val p = password.text.toString()
        if (e.isBlank() || p.isEmpty()) { show("Saisissez l'email et le mot de passe."); return }
        setBusy(true); show("Connexion…")
        lifecycleScope.launch {
            try {
                withContext(Dispatchers.IO) { Auth.signIn(this@MainActivity, e, p) }
                password.text.clear()
                show("Connecté. Activez la synchronisation automatique ou synchronisez manuellement.")
            } catch (ex: AuthException) {
                show(ex.message ?: "Connexion impossible.")
            } catch (ex: Exception) {
                show("Connexion impossible : vérifiez le réseau.")
            } finally {
                setBusy(false); refreshUi()
            }
        }
    }

    private fun doLogout() {
        foregroundSleepJob?.cancel()
        foregroundSleepJob = null
        AutoSleep.logout(this)
        stopGoogleSleep(silent = true)
        Auth.signOut(this)
        stepsExpanded = false
        btnStepsOptions.text = "Pas (facultatif) ▾"
        show("Déconnecté : le jeton de session a été effacé de ce téléphone. Pour retirer aussi les autorisations de lecture, utilisez les réglages Health Connect.")
        refreshUi()
    }

    private fun requestPermission() {
        requestedSleep = false
        requestedAuto = false
        permissionLauncher.launch(setOf(readSteps))
    }

    private fun toggleAutoSleep() {
        if (!Auth.isSignedIn(this)) return
        if (AutoSleep.enabled(this)) {
            foregroundSleepJob?.cancel()
            foregroundSleepJob = null
            AutoSleep.disable(this)
            show("Synchronisation automatique désactivée. L'import manuel reste disponible.")
            refreshUi()
        } else {
            AutoSleep.enable(this)
            show("Synchronisation automatique activée. Autorisez Santé Connect et/ou activez la détection Google.")
            refreshUi()
            requestAutoPermission()
        }
    }

    private fun requestAutoPermission() {
        if (!AutoSleep.enabled(this)) return
        lifecycleScope.launch {
            try {
                val background = HealthSleepReader.backgroundAvailable(this@MainActivity)
                if (HealthConnectClient.getSdkStatus(this@MainActivity) != HealthConnectClient.SDK_AVAILABLE) {
                    show("Santé Connect indisponible. La détection Google reste possible.")
                    AutoSleep.trigger(this@MainActivity)
                    resumeAutoSleep()
                    return@launch
                }
                val client = HealthConnectClient.getOrCreate(this@MainActivity)
                val required = if (background) setOf(readSleep, HealthSleepReader.readBackground) else setOf(readSleep)
                if (!client.permissionController.getGrantedPermissions().containsAll(required)) {
                    requestedAuto = true
                    permissionLauncher.launch(required)
                } else {
                    if (!background) show("Lecture en arrière-plan indisponible sur cet appareil. Reprise automatique à l’ouverture du compagnon.")
                    AutoSleep.trigger(this@MainActivity)
                    resumeAutoSleep()
                }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { show("Autorisation Santé Connect indisponible ; la détection Google reste possible.") }
        }
    }

    private fun openHealthConnectSettings() {
        try {
            startActivity(Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))
        } catch (e: Exception) {
            show("Ouvrez Réglages Android › Applications › Health Connect › Autorisations.")
        }
    }

    private fun openStore() {
        val pkg = "com.google.android.apps.healthdata"
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg")))
        } catch (e: Exception) {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$pkg")))
        }
    }

    private fun requestGoogleSleep() {
        if (Build.VERSION.SDK_INT < 29) { show("Détection Google : Android 10 ou plus nécessaire."); return }
        if (!GoogleSleep.allowed(this)) activityPermission.launch(Manifest.permission.ACTIVITY_RECOGNITION)
        else enableGoogleSleep()
    }

    private fun enableGoogleSleep() {
        val uid = Auth.uid(this) ?: return
        if (!GoogleSleep.allowed(this)) return
        setBusy(true)
        GoogleSleep.begin(this, uid)
        ActivityRecognition.getClient(this).requestSleepSegmentUpdates(GoogleSleep.pending(this),
            SleepSegmentRequest(SleepSegmentRequest.SEGMENT_EVENTS_ONLY))
            .addOnSuccessListener {
                if (Auth.uid(this) == uid) {
                    show(if (AutoSleep.enabled(this)) "Détection Google activée, avec import automatique." else "Détection Google activée. La prochaine nuit estimée sera conservée sur ce téléphone jusqu’à sa synchronisation.")
                    AutoSleep.trigger(this)
                }
                setBusy(false); refreshUi()
            }.addOnFailureListener {
                GoogleSleep.clear(this); show("Détection Google indisponible. Santé Connect reste utilisable.")
                setBusy(false); refreshUi()
            }
    }

    private fun stopGoogleSleep(silent: Boolean = false) {
        GoogleSleep.clear(this)
        if (!silent) setBusy(true)
        ActivityRecognition.getClient(this).removeSleepSegmentUpdates(GoogleSleep.pending(this))
            .addOnCompleteListener {
                GoogleSleep.pending(this).cancel()
                if (!silent) { show("Détection désactivée. Résultat local effacé."); setBusy(false); refreshUi() }
            }
    }

    private fun syncSleep() {
        setBusy(true); show("Recherche de la dernière nuit…")
        lifecycleScope.launch {
            try {
                val uid = Auth.uid(this@MainActivity) ?: throw AuthException("Session absente : reconnectez-vous.")
                val now = Instant.now()
                val zone = ZoneId.systemDefault()
                val direct = GoogleSleep.latest(this@MainActivity, now, zone)
                var hc: ImportedNight? = null
                if (HealthConnectClient.getSdkStatus(this@MainActivity) == HealthConnectClient.SDK_AVAILABLE) {
                    try {
                        val client = HealthConnectClient.getOrCreate(this@MainActivity)
                        if (readSleep in client.permissionController.getGrantedPermissions()) hc = HealthSleepReader.read(this@MainActivity, now, zone)
                        else if (direct == null) {
                            requestedSleep = true
                            requestedAuto = false
                            permissionLauncher.launch(setOf(readSleep))
                            return@launch
                        }
                    } catch (ex: CancellationException) { throw ex }
                    catch (_: Exception) { if (direct == null) { show("Lecture Santé Connect indisponible. Rien n’a été envoyé."); return@launch } }
                }
                val night = SleepSync.preferred(hc, direct)
                if (night == null) {
                    show("Aucune nuit récente trouvée. Activez la détection sans montre ou vérifiez l’export de Sleep vers Santé Connect. Rien n’a été envoyé.")
                    return@launch
                }
                val result = SleepImport.send(this@MainActivity, uid, night, false) {
                    if (night.source == "health-connect") HealthSleepReader.canRead(this@MainActivity, false)
                    else GoogleSleep.allowed(this@MainActivity) && GoogleSleep.prefs(this@MainActivity).getString("owner", null) == uid
                }
                val source = if (night.source == "google-sleep") "Google (estimation)" else "Santé Connect"
                if (result.preserved) show("Une nuit est déjà synchronisée pour cette date. Elle reste disponible.")
                else if (result.written) {
                    show("Nuit du ${night.day} synchronisée : ${night.minutes / 60} h %02d · $source. Retrouvez-la dans Le Général › Sommeil.".format(night.minutes % 60))
                } else if (result.error != null) show(Firestore.explain(result.error))
                else show("Aucun nouvel import.")
            } catch (ex: CancellationException) {
                throw ex
            } catch (ex: AuthException) {
                show(ex.message ?: "Session invalide.")
                refreshUi()
            } catch (_: Exception) {
                show("Synchronisation impossible. Vérifiez la connexion et réessayez.")
            } finally { setBusy(false); refreshUi() }
        }
    }

    private fun syncNow() {
        setBusy(true); show("Lecture des pas dans Health Connect…")
        lifecycleScope.launch {
            try {
                val uid = Auth.uid(this@MainActivity) ?: throw AuthException("Session absente : reconnectez-vous.")
                val client = HealthConnectClient.getOrCreate(this@MainActivity)
                if (readSteps !in client.permissionController.getGrantedPermissions()) {
                    show("Autorisation de lecture des pas absente.")
                    return@launch
                }

                val zone = ZoneId.systemDefault()
                val entries = mutableListOf<DaySteps>()
                for (day in SyncLogic.lastDays(LocalDate.now(zone), 7)) {
                    val start = day.atStartOfDay(zone).toInstant()
                    val end = day.plusDays(1).atStartOfDay(zone).toInstant()
                    val result = client.aggregate(
                        AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, end)),
                    )
                    val steps = result[StepsRecord.COUNT_TOTAL]
                    // Aucun enregistrement = aucune donnée : on n'envoie rien (jamais 0 inventé).
                    if (SyncLogic.isSendable(steps)) {
                        entries += DaySteps(day.toString(), steps!!, result.dataOrigins.map { it.packageName })
                    }
                }
                if (entries.isEmpty()) {
                    show(
                        "Health Connect ne contient aucun pas sur les 7 derniers jours. Rien n'a été envoyé.\n\n" +
                            "Une application doit écrire vos pas dans Health Connect (par exemple Google Fit ou Fitbit).",
                    )
                    return@launch
                }

                val device = (Build.MANUFACTURER.replaceFirstChar { it.uppercase() } + " " + Build.MODEL).trim()
                val body = SyncLogic.buildCommitBody(Config.PROJECT_ID, uid, entries, device)
                val res = withContext(Dispatchers.IO) {
                    val token = Auth.freshIdToken(this@MainActivity)
                    Firestore.commit(token, body)
                }
                if (res.ok) {
                    val today = entries.lastOrNull { it.day == LocalDate.now(zone).toString() }
                    show(
                        "Envoi réussi : ${entries.size} jour(s) synchronisé(s)." +
                            (today?.let { "\nAujourd'hui : ${it.steps} pas." } ?: "\nAucun pas enregistré pour aujourd'hui.") +
                            "\n\nOuvrez Le Général › Santé › Santé & Équilibre pour les voir.",
                    )
                } else {
                    show(Firestore.explain(res))
                }
            } catch (ex: AuthException) {
                show(ex.message ?: "Session invalide.")
                refreshUi()
            } catch (ex: SecurityException) {
                show("Lecture refusée par Health Connect : accordez l'autorisation.")
                refreshUi()
            } catch (ex: Exception) {
                show("Échec de la synchronisation : ${ex.javaClass.simpleName}. Vérifiez le réseau et réessayez.")
            } finally {
                setBusy(false)
            }
        }
    }
}
