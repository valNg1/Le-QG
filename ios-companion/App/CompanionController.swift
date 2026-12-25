import Foundation
import Combine

@MainActor final class CompanionController: ObservableObject {
    static let shared = CompanionController()
    private let reader = HealthSleepReader()
    private let firebase = FirebaseClient()
    private var session = SessionVault.load()
    private var syncTask: Task<Void,Never>?
    private var syncID: UUID?
    private var queued = false
    @Published private(set) var email: String? = nil
    @Published private(set) var autoEnabled = false
    @Published private(set) var busy = false
    @Published private(set) var message = "Connecte-toi au même compte que sur legeneral.org."
    private init() { updateState() }

    private func updateState() {
        email = session?.email
        autoEnabled = session?.autoSync == true
        if let s = session { message = s.autoSync ? "Import automatique autorisé. En attente de données Apple Santé." : "Prêt à synchroniser ta dernière nuit." }
    }

    // Invoked at native launch so HealthKit can attach a pending background observer.
    func restore() {
        if session == nil { session = SessionVault.load(); updateState() }
        guard session?.autoSync == true else { return }
        registerObserver()
    }
    private func registerObserver() {
        reader.observe { [weak self] in await self?.backgroundSync() }
    }

    func signIn(email: String, password: String) async {
        guard session == nil, !busy, !email.isEmpty, !password.isEmpty else { return }
        busy = true; defer { busy = false }
        do {
            let next = try await firebase.signIn(email: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password)
            try SessionVault.save(next)
            session = next
            updateState()
        } catch { message = (error as? CompanionError)?.errorDescription ?? "Connexion indisponible. Réessaie." }
    }

    private func invalidateWork() {
        syncTask?.cancel(); syncTask = nil; syncID = nil; queued = false; busy = false
    }
    func signOut() {
        invalidateWork()
        reader.stopObserving()
        session = nil
        updateState()
        do { try SessionVault.clear(); message = "Déconnecté. Aucune nouvelle nuit ne sera envoyée." }
        catch { message = "Session locale inaccessible. Retire également l’autorisation Sommeil dans Santé pour arrêter les nouveaux imports." }
        Task { await reader.disableDelivery() }
    }

    // Changing automatic consent is separate from granting read access to HealthKit.
    func setAuto(_ enable: Bool) async {
        guard var current = session else { return }
        if !enable {
            invalidateWork()
            reader.stopObserving()
            current.autoSync = false; current.generation = UUID()
            session = current
            do {
                try SessionVault.save(current)
                updateState()
                message = "Import automatique désactivé."
            } catch {
                signOut()
            }
            await reader.disableDelivery()
            return
        }
        guard !busy, !current.autoSync else { return }
        let generation = current.generation
        busy = true; defer { busy = false }
        do {
            try await reader.requestRead()
            guard session?.generation == generation else { return }
            current.autoSync = true; current.generation = UUID()
            try SessionVault.save(current)
            session = current
            updateState()
            registerObserver()
            do {
                try await reader.enableDelivery()
                message = "Import automatique autorisé; iOS synchronise selon disponibilité."
            } catch { message = "Autorisation enregistrée. Livraison en arrière-plan indisponible; réessai à l’ouverture." }
        } catch { message = "Accès Apple Santé indisponible. Aucun import automatique activé." }
        busy = false
        if session?.autoSync == true { await backgroundSync() }
    }

    func foreground() {
        restore()
        guard session?.autoSync == true else { return }
        Task { await backgroundSync() }
    }
    private func backgroundSync() async {
        guard session?.autoSync == true else { return }
        if busy { queued = true; return }
        await sync(automatic: true, explicitReimport: false)
    }

    func manualSync(reimport: Bool = false) async {
        guard session != nil, !busy else { return }
        await sync(automatic:false,explicitReimport:reimport)
    }

    private func sync(automatic: Bool, explicitReimport: Bool) async {
        guard let captured = session, !busy, !automatic || captured.autoSync else { return }
        busy = true
        let op = UUID(); syncID = op
        let task = Task { @MainActor in
            defer {
                if syncID == op {
                    busy = false; syncTask = nil; syncID = nil
                    if queued {
                        queued = false
                        Task { await backgroundSync() }
                    }
                }
            }
            @MainActor func allowed() -> Bool {
                session?.uid == captured.uid && session?.generation == captured.generation &&
                    (!automatic || session?.autoSync == true) && syncID == op
            }
            do {
                message = "Recherche de ta dernière nuit…"
                if !automatic { try await reader.requestRead() }
                try Task.checkCancellation()
                guard allowed() else { return }
                guard let night = try await reader.latest() else {
                    if allowed() { message = "Aucune nuit récente lisible dans Apple Santé. Vérifie les données et l’autorisation Sommeil." }
                    return
                }
                guard allowed() else { return }
                let fresh = try await firebase.refreshed(captured)
                guard allowed() else { return }
                try SessionVault.save(fresh); session = fresh
                let result = try await firebase.importNight(night, session:fresh,explicitReimport:explicitReimport,authorized:allowed)
                guard allowed() else { return }
                switch result {
                case .written, .unchanged: message = "Nuit du \(night.day) synchronisée : \(night.night / 60) h \(String(format: "%02d",night.night % 60))."
                case .richer: message = "Nuit du \(night.day) déjà importée avec davantage de données; conservée."
                case .deleted: message = "Nuit supprimée volontairement. Pour la restaurer, utilise Réimporter."
                }
            } catch is CancellationError { }
            catch {
                if allowed() {
                    message = (error as? CompanionError)?.errorDescription ?? "Import différé. Réessaie après ouverture de Santé et vérification de la connexion."
                }
            }
        }
        syncTask = task
        await task.value
    }
}
