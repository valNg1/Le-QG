package org.legeneral.sleepdirectpoc;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.pm.PermissionInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.regex.Matcher;
import java.util.Map;
import java.util.LinkedHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String READ = "com.urbandroid.sleep.READ";
    private static final Uri RECORDS = Uri.parse("content://com.urbandroid.sleep.history/records");
    private static final String[] STAGES = {"REM", "LIGHT", "DEEP", "AWAKE"};
    private static final String[] FRENCH = {"Paradoxal (REM)", "Léger (N1/N2 regroupés)", "Profond (N3)", "Éveil"};
    private TextView result;
    private Button read;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = (int)(20 * getResources().getDisplayMetrics().density);
        root.setPadding(pad,pad,pad,pad);
        scroll.addView(root);
        setContentView(scroll);
        TextView title = new TextView(this);
        title.setText("Le Général\nTest local · Phases Sleep");
        title.setTextSize(25); root.addView(title);
        TextView info = new TextView(this);
        info.setText("Ce test lit la dernière nuit terminée dans Sleep as Android, avec ton accord. Il n'envoie rien sur Internet, ne modifie aucun enregistrement et ne lit ni sons, ni localisation, ni notes, ni constantes. Aucune valeur n'est inventée.");
        info.setTextSize(17); root.addView(info);
        read = new Button(this); read.setText("Lire la dernière nuit de Sleep"); root.addView(read);
        result = new TextView(this); result.setTextSize(18); result.setText("En attente de ton accord."); root.addView(result);
        read.setOnClickListener(v -> requestRead());
        Button clear = new Button(this); clear.setText("Effacer l'affichage"); root.addView(clear);
        clear.setOnClickListener(v -> result.setText("Affichage effacé."));
    }

    private void requestRead() {
        if (checkSelfPermission(READ) == PackageManager.PERMISSION_GRANTED) { runRead(); return; }
        try {
            PermissionInfo p = getPackageManager().getPermissionInfo(READ, 0);
            if ((p.protectionLevel & PermissionInfo.PROTECTION_MASK_BASE) == PermissionInfo.PROTECTION_DANGEROUS) {
                requestPermissions(new String[]{READ}, 74); return;
            }
        } catch (PackageManager.NameNotFoundException e) {
            result.setText("Permission Sleep introuvable. Vérifie que Sleep as Android est installé."); return;
        }
        result.setText("Sleep ne permet pas cette lecture avec la permission disponible. Aucun accès forcé.");
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(code, permissions, grants);
        if (code == 74) {
            if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) runRead();
            else result.setText("Autorisation non accordée : aucune donnée lue.");
        }
    }

    private void runRead() {
        read.setEnabled(false); result.setText("Lecture locale...");
        new Thread(() -> {
            String message;
            try { message = inspect(); }
            catch (SecurityException e) { message = "Accès refusé par Sleep/Android. Aucun contournement."; }
            catch (RuntimeException e) { message = "Lecture impossible : " + e.getClass().getSimpleName() + ". Aucun détail personnel affiché."; }
            final String output = message;
            runOnUiThread(() -> { if (!isFinishing() && !isDestroyed()) { result.setText(output); read.setEnabled(true); } });
        }).start();
    }

    private String inspect() {
        long now = System.currentTimeMillis();
        long since = now - TimeUnit.DAYS.toMillis(2);
        // Only fields necessary to identify completed sleep records. No broad projection.
        long id = -1, start = 0, end = 0;
        try (Cursor c = getContentResolver().query(RECORDS,
            new String[]{"_id","startTime","toTime","finished"},
            "startTime > ?",new String[]{Long.toString(since)},"startTime DESC")) {
            if (c == null) return "Le fournisseur Sleep n'est pas disponible.";
            while (c.moveToNext()) {
                long s=c.getLong(1), e=c.getLong(2);
                if (c.getInt(3)==1 && s>=since && e>s && e<=now && e-s<=TimeUnit.HOURS.toMillis(24) && e> end) {
                    id=c.getLong(0); start=s; end=e;
                }
            }
        }
        if (id<0) return "Aucune nuit terminée trouvée dans Sleep depuis 48 h.";
        SimpleDateFormat fmt = new SimpleDateFormat("dd/MM HH:mm",Locale.FRANCE);
        StringBuilder out = new StringBuilder("Nuit Sleep trouvée\nDébut : ").append(fmt.format(new Date(start)))
            .append("\nFin : ").append(fmt.format(new Date(end))).append("\nIntervalle : ").append(duration(end-start))
            .append(" (temps écoulé, pas forcément dormi)\n\n");
        // Query exactly that record, only phase/event columns; other events are ignored
        // in memory. Raw event data is never displayed, persisted, logged or transmitted.
        try (Cursor c = getContentResolver().query(RECORDS,new String[]{"_id","eventLabels","events"},
            "_id = ?",new String[]{Long.toString(id)},null)) {
            if (c==null || !c.moveToFirst() || c.getLong(0)!=id) return out.append("Détails des phases indisponibles.").toString();
            String labels = boundedText(c,1), events = boundedText(c,2);
            out.append("Format des champs (diagnostic) :\n")
                .append("Libellés : ").append(kind(c,1)).append("\nÉvénements : ").append(kind(c,2)).append("\n\n");
            Map<String,Long> totals = aggregate(events, start, end);
            boolean supported = totals != null && !totals.isEmpty();
            if (supported) {
                out.append("Phases estimées, paires complètes identifiées :\n");
                for(int i=0;i<STAGES.length;i++) {
                    Long value=totals.get(STAGES[i]);
                    out.append(FRENCH[i]).append(" : ").append(value==null?"non disponible":duration(value)).append("\n");
                }
            } else {
                out.append("Durées des phases non décodées.\n");
                boolean any=false;
                for(int i=0;i<STAGES.length;i++) {
                    int count=countLabel(labels,STAGES[i])+countLabel(events,STAGES[i]);
                    if(count>0) { any=true; out.append(FRENCH[i]).append(" : libellés détectés\n"); }
                }
                if(!any) out.append("Aucun libellé de phase lisible dans le format reçu.\n");
                out.append("Ce résultat ne signifie pas que les phases sont absentes de Sleep.");
            }
        } catch (IllegalArgumentException ex) {
            out.append("Colonnes des phases non accessibles dans cette version de Sleep.");
        }
        return out.toString();
    }

    private static String kind(Cursor c,int i) {
        switch(c.getType(i)) {
            case Cursor.FIELD_TYPE_NULL:return "absent";
            case Cursor.FIELD_TYPE_STRING:return "texte ("+c.getString(i).length()+" caractères)";
            case Cursor.FIELD_TYPE_BLOB:return "binaire ("+c.getBlob(i).length+" octets)";
            case Cursor.FIELD_TYPE_INTEGER:return "entier";
            case Cursor.FIELD_TYPE_FLOAT:return "nombre";
            default:return "inconnu";
        }
    }
    private static String boundedText(Cursor c,int i) {
        if(c.getType(i)!=Cursor.FIELD_TYPE_STRING) return "";
        String s=c.getString(i);
        return s!=null && s.length()<=1000000?s:"";
    }
    static int countLabel(String text,String phase) {
        Matcher m=Pattern.compile("(?<![A-Z_])"+phase+"_(START|END)(?![A-Z_])").matcher(text);
        int n=0; while(m.find()) n++; return n;
    }
    static String duration(long ms) {
        long min=TimeUnit.MILLISECONDS.toMinutes(ms);
        return (min/60)+" h "+(min%60)+" min";
    }
    // Accept only documented label+timestamp structure; no conjectural binary decoding.
    // Unknown or ambiguous data stays unavailable rather than deriving false stages.
    static Map<String,Long> aggregate(String text,long start,long end) {
        Map<String,Long> open=new LinkedHashMap<>(), totals=new LinkedHashMap<>();
        long previous = start;
        try {
            JSONArray a = new JSONArray(text);
            for (int i=0;i<a.length();i++) {
                JSONObject o=a.optJSONObject(i); if(o==null) continue;
                String label=o.optString("label","");
                String stage=null; boolean opening=false;
                for(String s:STAGES) {
                    if(label.equals(s+"_START")) {stage=s;opening=true;break;}
                    if(label.equals(s+"_END")) {stage=s;break;}
                }
                if(stage==null) continue;
                long t=o.optLong("timestamp",-1);
                if(t<previous || t<start || t>end) return null;
                previous=t;
                if(opening) {
                    if(!open.isEmpty()) return null; // overlap or duplicate
                    open.put(stage,t);
                } else {
                    Long begin=open.remove(stage);
                    if(begin==null || t<=begin) return null;
                    totals.put(stage,totals.getOrDefault(stage,0L)+t-begin);
                }
            }
            if(!open.isEmpty()) return null;
            return totals;
        } catch(Exception e) { return null; }
    }
}
