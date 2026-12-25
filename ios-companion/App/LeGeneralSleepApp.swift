import SwiftUI
import UIKit

@MainActor final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        CompanionController.shared.restore()
        return true
    }
}
@main @MainActor struct LeGeneralSleepApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var controller = CompanionController.shared
    @Environment(\.scenePhase) private var scenePhase
    var body: some Scene {
        WindowGroup {
            ContentView(controller:controller)
                .onChange(of:scenePhase) { phase in if phase == .active { controller.foreground() } }
        }
    }
}
struct ContentView: View {
    @ObservedObject var controller: CompanionController
    @State private var email = ""
    @State private var password = ""
    @State private var confirmReimport = false
    @State private var confirmAuto = false
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment:.leading,spacing:22) {
                    Text("Le Général").font(.largeTitle.bold()).foregroundStyle(Color.mint)
                    Text("Sommeil · Apple Santé").font(.title2.bold())
                    Text("Envoie uniquement la durée, les horaires et les phases disponibles de la dernière nuit vers ton compte personnel Le Général. Aucun pas, son ni donnée cardiaque transmis.")
                        .foregroundStyle(.secondary)
                    if let account = controller.email {
                        Text("Compte : " + account).font(.footnote).textSelection(.enabled)
                        Button { Task { await controller.manualSync() } } label: {
                            Label("Synchroniser ma nuit",systemImage:"arrow.triangle.2.circlepath")
                                .frame(maxWidth:.infinity)
                        }.buttonStyle(.borderedProminent).disabled(controller.busy)
                        Button {
                            if controller.autoEnabled { Task { await controller.setAuto(false) } }
                            else { confirmAuto = true }
                        } label: {
                            Text(controller.autoEnabled ? "Désactiver la synchronisation automatique" : "Activer la synchronisation automatique")
                                .frame(maxWidth:.infinity)
                        }.buttonStyle(.bordered).disabled(controller.busy && !controller.autoEnabled)
                        Text(controller.autoEnabled ? "Synchronisation automatique active selon les données disponibles et les décisions d’iOS." : "Automatique désactivé. L’import manuel reste possible.")
                            .font(.footnote).foregroundStyle(.secondary)
                        Button("Réimporter une nuit supprimée") { confirmReimport = true }.disabled(controller.busy)
                        Button("Se déconnecter", role:.destructive) { controller.signOut() }.font(.footnote)
                    } else {
                        TextField("Adresse e-mail Le Général",text:$email)
                            .keyboardType(.emailAddress).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(.roundedBorder)
                        SecureField("Mot de passe",text:$password).textContentType(.password).textFieldStyle(.roundedBorder)
                        Button("Se connecter") {
                            let entered = password; password = ""
                            Task { await controller.signIn(email:email,password:entered) }
                        }.buttonStyle(.borderedProminent).disabled(controller.busy || email.isEmpty || password.isEmpty)
                    }
                    if controller.busy { ProgressView() }
                    Text(controller.message).font(.body).accessibilityAddTraits(.updatesFrequently)
                    Link("Ouvrir mon tableau de bord",destination:URL(string:"https://legeneral.org/")!)
                    Text("Autorisation modifiable dans Santé sur ton iPhone. Les données déjà importées restent sur ton compte jusqu’à suppression dans Le Général.")
                        .font(.footnote).foregroundStyle(.secondary)
                }.padding(24)
            }.navigationBarTitleDisplayMode(.inline)
        }
        .alert("Importer automatiquement ?",isPresented:$confirmAuto) {
            Button("Autoriser l’envoi") { Task { await controller.setAuto(true) } }
            Button("Annuler",role:.cancel) {}
        } message: { Text("Lorsque Santé enregistre ta nuit, autoriser Le Général à transmettre uniquement les données Sommeil indiquées, dans ton compte personnel.") }
        .alert("Restaurer une nuit supprimée volontairement ?",isPresented:$confirmReimport) {
            Button("Réimporter") { Task { await controller.manualSync(reimport:true) } }
            Button("Annuler",role:.cancel) {}
        } message: { Text("La dernière nuit disponible dans Santé peut remplacer l’import Apple Santé supprimé. Les autres sources et saisies ne bougent pas.") }
    }
}
