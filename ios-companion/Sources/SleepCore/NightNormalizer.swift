import Foundation
public enum Stage: String, Codable, Hashable { case inBed, sleeping, light, deep, rem, awake, unknown }
public struct SleepSample {
    public let source: String
    public let start: Date
    public let end: Date
    public let stage: Stage
    public init(source: String, start: Date, end: Date, stage: Stage) {
        self.source = source; self.start = start; self.end = end; self.stage = stage
    }
}
public struct Segment: Codable, Equatable {
    public let stage: Stage
    public let startOffsetSeconds: Int
    public let endOffsetSeconds: Int
}
public struct AppleNight: Equatable {
    public let day: String
    public let night: Int
    public let start: Date
    public let end: Date
    public let light: Int?
    public let deep: Int?
    public let rem: Int?
    public let awake: Int?
    public let inBed: Int?
    public let timeline: [Segment]
}
public enum NightNormalizer {
    public static func latest(_ samples: [SleepSample], now: Date, calendar: Calendar) -> AppleNight? { nil }
}
public enum ImportPolicy {
    public static func shouldWrite(deleted: Bool, oldPhases: Set<String>, candidatePhases: Set<String>, explicitReimport: Bool) -> Bool { false }
}
