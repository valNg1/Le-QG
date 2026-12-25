import Foundation
import Security

// Public Firebase client configuration already used in the web and Android apps.
// Authorization depends on the signed-in user's ID token and owner-only Firestore rules.
struct FirebaseSession: Codable {
    let uid: String
    let email: String
    var idToken: String
    var refreshToken: String
    var expires: Date
    var autoSync: Bool
    var generation: UUID
}
enum SessionVault {
    private static let key: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "org.legeneral.sleep.ios.session",
        kSecAttrAccount as String: "firebase", kSecAttrSynchronizable as String: false
    ]
    static func load() -> FirebaseSession? {
        var query = key
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(FirebaseSession.self, from: data)
    }
    static func save(_ session: FirebaseSession) throws {
        let data = try JSONEncoder().encode(session)
        let result = SecItemUpdate(key as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if result == errSecSuccess { return }
        if result != errSecItemNotFound { throw CompanionError.storage }
        var attrs = key
        attrs[kSecValueData as String] = data
        attrs[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        guard SecItemAdd(attrs as CFDictionary, nil) == errSecSuccess else { throw CompanionError.storage }
    }
    static func clear() throws {
        let status = SecItemDelete(key as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw CompanionError.storage }
    }
}

@MainActor final class FirebaseClient {
    private let apiKey = "AIzaSyBjQ72rEOs71--GgpQn7zJP24eNMGUSicU"
    private let database = "projects/le-qg-1a6e7/databases/(default)/documents"
    private let transport: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil; config.httpCookieStorage = nil
        config.timeoutIntervalForRequest = 15; config.timeoutIntervalForResource = 30
        return URLSession(configuration: config)
    }()
    private func call(_ url: String, method: String = "GET", data: Data? = nil,
                      contentType: String = "application/json", token: String? = nil) async throws -> (Int, [String: Any]) {
        guard let endpoint = URL(string: url), endpoint.scheme == "https" else { throw CompanionError.network }
        var request = URLRequest(url: endpoint)
        request.httpMethod = method
        request.httpBody = data
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        request.setValue("https://legeneral.org/", forHTTPHeaderField: "Referer")
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        let (body,response) = try await transport.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw CompanionError.network }
        return (http.statusCode, (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] ?? [:])
    }
    private func encode(_ json: [String: Any]) throws -> Data {
        try JSONSerialization.data(withJSONObject: json, options: [.sortedKeys])
    }
    private func validUid(_ uid: String) -> Bool { uid.range(of: "^[A-Za-z0-9_-]{1,128}$", options: .regularExpression) != nil }

    func signIn(email: String, password: String) async throws -> FirebaseSession {
        let (status,json) = try await call("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + apiKey,
            method: "POST", data: encode(["email": email, "password": password, "returnSecureToken": true]))
        guard (200..<300).contains(status) else { throw status == 400 || status == 401 ? CompanionError.loginFailed : CompanionError.network }
        guard let uid = json["localId"] as? String, validUid(uid), let id = json["idToken"] as? String,
              let refresh = json["refreshToken"] as? String, let interval = json["expiresIn"] as? String,
              let seconds = TimeInterval(interval), seconds > 0 else { throw CompanionError.invalidSession }
        return FirebaseSession(uid: uid, email: email, idToken: id, refreshToken: refresh,
                               expires: Date().addingTimeInterval(seconds), autoSync: false, generation: UUID())
    }

    func refreshed(_ session: FirebaseSession) async throws -> FirebaseSession {
        if session.expires > Date().addingTimeInterval(60) { return session }
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        guard let refresh = session.refreshToken.addingPercentEncoding(withAllowedCharacters: allowed) else { throw CompanionError.invalidSession }
        let form = Data(("grant_type=refresh_token&refresh_token=" + refresh).utf8)
        let (status,json) = try await call("https://securetoken.googleapis.com/v1/token?key=" + apiKey,
            method:"POST", data:form, contentType:"application/x-www-form-urlencoded")
        guard (200..<300).contains(status) else {
            if status == 400 || status == 401 || status == 403 { throw CompanionError.invalidSession }
            throw CompanionError.network
        }
        guard let uid = json["user_id"] as? String, uid == session.uid, validUid(uid),
              let id = json["id_token"] as? String, let newRefresh = json["refresh_token"] as? String,
              let interval = json["expires_in"] as? String, let seconds = TimeInterval(interval), seconds > 0
        else { throw CompanionError.invalidSession }
        var next = session
        next.idToken=id; next.refreshToken=newRefresh; next.expires=Date().addingTimeInterval(seconds)
        return next
    }

    enum Outcome { case written, unchanged, richer, deleted }
    private let phaseKeys = ["light","deep","rem","awake","inBed","timeline"]
    private func int(_ n: Int) -> [String: Any] { ["integerValue": String(n)] }
    private func str(_ s: String) -> [String: Any] { ["stringValue": s] }

    // Every write targets the authenticated UID, and a single Apple-source document.
    func importNight(_ night: AppleNight, session: FirebaseSession, explicitReimport: Bool,
                     authorized: @MainActor () -> Bool) async throws -> Outcome {
        guard validUid(session.uid), night.day.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil
        else { throw CompanionError.invalidSession }
        let name = database + "/users/" + session.uid + "/data/piliers-apple-" + night.day
        let endpoint = "https://firestore.googleapis.com/v1/" + name
        let fmt = ISO8601DateFormatter()
        @MainActor func check() throws {
            try Task.checkCancellation()
            guard authorized() else { throw CancellationError() }
        }
        for _ in 0..<3 {
            try check()
            let (readCode, document) = try await call(endpoint, token: session.idToken)
            try check()
            guard readCode == 404 || (200..<300).contains(readCode) else {
                if readCode == 401 { throw CompanionError.invalidSession }; throw CompanionError.refused
            }
            let old = document["fields"] as? [String: Any] ?? [:]
            let deleted = (old["deleted"] as? [String: Any])?["booleanValue"] as? Bool == true
            let oldPhases = Set(phaseKeys.filter { old[$0] != nil })
            var fields: [String: Any] = ["source": str("apple-health"), "date":str(night.day),
                "night": int(night.night), "start":str(fmt.string(from: night.start)), "end":str(fmt.string(from: night.end))]
            let values = [("light",night.light),("deep",night.deep),("rem",night.rem),("awake",night.awake),("inBed",night.inBed)]
            for (key,value) in values { if let value { fields[key] = int(value) } }
            if !night.timeline.isEmpty {
                let segments = night.timeline.map { segment -> [String: Any] in
                    ["mapValue": ["fields": ["stage":str(segment.stage.rawValue), "startOffsetSeconds":int(segment.startOffsetSeconds),
                                             "endOffsetSeconds":int(segment.endOffsetSeconds)]]]
                }
                fields["timeline"] = ["arrayValue": ["values": segments]]
            }
            let newPhases = Set(phaseKeys.filter { fields[$0] != nil })
            guard ImportPolicy.shouldWrite(deleted:deleted,oldPhases:oldPhases,candidatePhases:newPhases,explicitReimport:explicitReimport)
            else { return deleted ? .deleted : .richer }
            if let target = old["target"] { fields["target"] = target }
            if readCode != 404, try encode(old) == encode(fields) { return .unchanged }
            let precondition: [String: Any]
            if readCode == 404 { precondition = ["exists":false] }
            else {
                guard let updateTime = document["updateTime"] as? String else { throw CompanionError.conflict }
                precondition = ["updateTime":updateTime]
            }
            try check()
            let (writeCode, result) = try await call("https://firestore.googleapis.com/v1/" + database + ":commit",
                method:"POST", data:encode(["writes":[["update":["name":name,"fields":fields],"currentDocument":precondition]]]), token:session.idToken)
            if (200..<300).contains(writeCode) { return .written }
            let reason = (result["error"] as? [String: Any])?["status"] as? String ?? ""
            if writeCode == 409 || writeCode == 412 || ["FAILED_PRECONDITION","ABORTED","ALREADY_EXISTS"].contains(reason) { continue }
            if writeCode == 401 { throw CompanionError.invalidSession }
            throw CompanionError.refused
        }
        throw CompanionError.conflict
    }
}
