package org.legeneral.pas

import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity

/** Écran exigé par Health Connect : pourquoi l'application lit les pas et le sommeil. */
class PermissionsRationaleActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val tv = TextView(this).apply {
            setPadding(48, 96, 48, 48)
            textSize = 16f
            text = "Le Général Pas peut lire vos pas et la durée de votre dernière nuit dans Santé Connect, avec deux autorisations distinctes.\n\n" +
                "• Les pas des 7 derniers jours sont envoyés vers VOTRE compte Le Général, lorsque vous appuyez sur « Synchroniser maintenant ».\n" +
                "• Ces données sont strictement personnelles : les autres membres du foyer et les administrateurs ne peuvent pas les lire.\n" +
                "• « Synchroniser ma nuit » envoie seulement la date du réveil et la durée, sans phases ni horaires. Aucun accès en arrière-plan.\n" +
                "• Vous pouvez retirer l'autorisation à tout moment dans les réglages Health Connect, et supprimer les données envoyées depuis « Sommeil » pour la nuit et « Santé & Équilibre » pour les pas."
        }
        setContentView(ScrollView(this).apply { addView(tv) })
    }
}
