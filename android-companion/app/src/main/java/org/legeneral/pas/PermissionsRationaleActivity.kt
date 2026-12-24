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
            text = "Le Général importe votre nuit depuis Santé Connect. L’autorisation de lecture des pas est indépendante et facultative.\n\n" +
                "• Les pas des 7 derniers jours sont envoyés vers VOTRE compte Le Général, lorsque vous appuyez sur « Synchroniser mes pas ».\n" +
                "• Ces données sont strictement personnelles : les autres utilisateurs et les administrateurs ne peuvent pas les lire.\n" +
                "• « Synchroniser ma nuit » envoie la date du réveil, la durée, les horaires et les phases agrégées disponibles. Sur activation explicite de la synchronisation automatique, ces seules données de sommeil sont importées en arrière-plan vers votre compte. La détection Google facultative conserve une estimation locale et la transmet si cette option est activée. Vous pouvez désactiver l’import automatique à tout moment. Aucun son ni donnée cardiaque envoyé.\n" +
                "• Vous pouvez retirer l'autorisation à tout moment dans les réglages Health Connect, et supprimer les données envoyées depuis « Sommeil » pour la nuit et « Santé & Équilibre » pour les pas."
        }
        setContentView(ScrollView(this).apply { addView(tv) })
    }
}
