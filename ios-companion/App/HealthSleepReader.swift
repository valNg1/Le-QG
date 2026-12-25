import Foundation
import HealthKit

enum CompanionError: LocalizedError {
    case unavailable, incomplete, invalidSession, loginFailed, storage, network, refused, conflict
    var errorDescription: String? {
        switch self {
        case .unavailable: return "Apple Santé n’est pas disponible sur cet appareil."
        case .incomplete: return "Trop de données pour une lecture sûre. Aucun import effectué."
        case .invalidSession: return "Session expirée : reconnecte-toi."
        case .loginFailed: return "Connexion Le Général refusée. Vérifie ton adresse et ton mot de passe."
        case .storage: return "Impossible de conserver une session sécurisée."
        case .network: return "Synchronisation différée. Vérifie ta connexion et réessaie."
        case .refused: return "Accès refusé par le service. Aucun nouvel import."
        case .conflict: return "Import modifié entre-temps. Réessaie."
        }
    }
}

@MainActor final class HealthSleepReader {
    private let store = HKHealthStore()
    private var observer: HKObserverQuery?
    private var type: HKCategoryType? { HKObjectType.categoryType(forIdentifier: .sleepAnalysis) }

    func requestRead() async throws {
        guard HKHealthStore.isHealthDataAvailable(), let type else { throw CompanionError.unavailable }
        // Never ask for permission to write HealthKit, or read any unrelated category.
        try await store.requestAuthorization(toShare: [], read: [type])
    }

    func latest() async throws -> AppleNight? {
        guard HKHealthStore.isHealthDataAvailable(), let type else { throw CompanionError.unavailable }
        let now = Date()
        let from = now.addingTimeInterval(-72 * 3600)
        let predicate = HKQuery.predicateForSamples(withStart: from, end: now, options: [])
        let samples: [HKCategorySample] = try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(sampleType: type, predicate: predicate, limit: 2000, sortDescriptors: nil) { _, samples, error in
                if let error { continuation.resume(throwing: error) }
                else { continuation.resume(returning: samples as? [HKCategorySample] ?? []) }
            }
            store.execute(query)
        }
        guard samples.count < 2000 else { throw CompanionError.incomplete }
        let input = samples.compactMap { sample -> SleepSample? in
            guard let stage = stage(sample.value) else { return nil }
            // Source names and device identifiers are local-only; only one origin is selected.
            let origin = sample.sourceRevision.source.bundleIdentifier + "|" + (sample.device?.localIdentifier ?? "")
            return SleepSample(source: origin, start: sample.startDate, end: sample.endDate, stage: stage)
        }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return NightNormalizer.latest(input, now: now, calendar: calendar)
    }

    private func stage(_ raw: Int) -> Stage? {
        switch raw {
        case HKCategoryValueSleepAnalysis.inBed.rawValue: return .inBed
        case HKCategoryValueSleepAnalysis.asleepUnspecified.rawValue: return .sleeping
        case HKCategoryValueSleepAnalysis.asleepCore.rawValue: return .light
        case HKCategoryValueSleepAnalysis.asleepDeep.rawValue: return .deep
        case HKCategoryValueSleepAnalysis.asleepREM.rawValue: return .rem
        case HKCategoryValueSleepAnalysis.awake.rawValue: return .awake
        default: return nil
        }
    }

    // Register the observer at application launch. Completion is always called, including on errors.
    func observe(_ update: @escaping @MainActor () async -> Void) {
        guard observer == nil, HKHealthStore.isHealthDataAvailable(), let type else { return }
        let query = HKObserverQuery(sampleType: type, predicate: nil) { _, completion, error in
            Task { @MainActor in
                defer { completion() }
                guard error == nil else { return }
                await update()
            }
        }
        observer = query
        store.execute(query)
    }

    func enableDelivery() async throws {
        guard let type, HKHealthStore.isHealthDataAvailable() else { throw CompanionError.unavailable }
        try await store.enableBackgroundDelivery(for: type, frequency: .immediate)
    }

    func stopObserving() {
        if let observer { store.stop(observer) }
        observer = nil
    }

    func disableDelivery() async {
        guard HKHealthStore.isHealthDataAvailable(), let type else { return }
        try? await store.disableBackgroundDelivery(for: type)
    }
}
