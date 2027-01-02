package org.legeneral.mobile.uat
import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity

class SleepRationaleActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val view = TextView(this).apply {
            setPadding(48, 96, 48, 48);textSize=16f
            text="Le Général UAT lit uniquement le sommeil dans Santé Connect après votre autorisation. La durée, les horaires et les phases disponibles sont affichés au premier plan, temporairement en mémoire. Aucun envoi réseau, aucune sauvegarde des mesures réelles dans cette recette. Vous pouvez arrêter la lecture dans Le Général et retirer l’autorisation dans Santé Connect."
        }
        setContentView(ScrollView(this).apply{addView(view)})
    }
}
