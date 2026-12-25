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
    private static let classified: Set<Stage> = [.light, .deep, .rem]
    private static let asleep: Set<Stage> = [.sleeping, .light, .deep, .rem]
    private static let maxGap: TimeInterval = 90 * 60

    public static func latest(_ samples: [SleepSample], now: Date, calendar: Calendar) -> AppleNight? {
        // Bound input and reject invalid or unfinished samples. Never combine independent HealthKit origins.
        guard samples.count <= 2000, let previousDay = calendar.date(byAdding: .day, value: -1, to: calendar.startOfDay(for: now)) else { return nil }
        let valid = samples.filter { $0.end > $0.start && $0.end <= now && $0.end.timeIntervalSince($0.start) <= 86400 }
        var best: AppleNight?
        var bestDetail = 0
        for (_, group) in Dictionary(grouping: valid, by: \.source).sorted(by: { $0.key < $1.key }) {
            let measured = group.filter { $0.stage != .inBed }.sorted { $0.start < $1.start }
            var clusters: [[SleepSample]] = []
            var edge = Date.distantPast
            for sample in measured {
                if clusters.isEmpty || sample.start.timeIntervalSince(edge) > maxGap {
                    clusters.append([sample]); edge = sample.end
                } else {
                    clusters[clusters.count - 1].append(sample); edge = max(edge, sample.end)
                }
            }
            for cluster in clusters {
                guard let start = cluster.map(\.start).min(), let end = cluster.map(\.end).max(),
                      end >= previousDay, end.timeIntervalSince(start) <= 86400,
                      let date = calendar.date(byAdding: .day, value: -1, to: calendar.startOfDay(for: end)),
                      let windowStart = calendar.date(bySettingHour: 22, minute: 0, second: 0, of: date),
                      let windowEnd = calendar.date(bySettingHour: 6, minute: 0, second: 0, of: end) else { continue }
                let boundaries = Array(Set(cluster.flatMap { [$0.start, $0.end] })).sorted()
                var timeline: [Segment] = []
                var seconds: [Stage: Int] = [:]
                var overnightSeconds: TimeInterval = 0
                for (a,b) in zip(boundaries,boundaries.dropFirst()) {
                    let kinds = Set(cluster.filter { $0.start <= a && $0.end >= b }.map(\.stage))
                    guard let stage = resolved(kinds) else { continue }
                    let from = Int(a.timeIntervalSince(start)), to = Int(b.timeIntervalSince(start))
                    guard to > from else { continue }
                    seconds[stage, default: 0] += to - from
                    if asleep.contains(stage) {
                        overnightSeconds += max(0, min(b,windowEnd).timeIntervalSince(max(a,windowStart)))
                    }
                    if let last = timeline.last, last.stage == stage, last.endOffsetSeconds == from {
                        timeline[timeline.count-1] = Segment(stage: stage, startOffsetSeconds: last.startOffsetSeconds, endOffsetSeconds: to)
                    } else { timeline.append(Segment(stage: stage, startOffsetSeconds: from, endOffsetSeconds: to)) }
                }
                let sleepSeconds = asleep.reduce(0) { $0 + (seconds[$1] ?? 0) }
                guard overnightSeconds >= 1800, sleepSeconds >= 60 else { continue }
                let detail = classified.reduce(0) { $0 + (seconds[$1] ?? 0) }
                let hasDetail = detail > 0 || seconds[.awake] != nil
                let bed = group.filter { $0.stage == .inBed && $0.start <= start && $0.end >= end }
                    .map { Int($0.end.timeIntervalSince($0.start) / 60) }.filter { $0 >= sleepSeconds / 60 && $0 <= 1440 }.min()
                let fmt = DateFormatter(); fmt.calendar = calendar; fmt.timeZone = calendar.timeZone
                fmt.locale = Locale(identifier: "en_US_POSIX"); fmt.dateFormat = "yyyy-MM-dd"
                let day = fmt.string(from: end)
                let candidate = AppleNight(day: day, night: sleepSeconds/60, start: start, end: end,
                    light: seconds[.light].map { $0/60 }, deep: seconds[.deep].map { $0/60 },
                    rem: seconds[.rem].map { $0/60 }, awake: seconds[.awake].map { $0/60 },
                    inBed: bed, timeline: hasDetail ? timeline : [])
                if let old = best {
                    if candidate.day < old.day || candidate.day == old.day && (detail < bestDetail || detail == bestDetail && candidate.night < old.night) { continue }
                }
                best = candidate; bestDetail = detail
            }
        }
        return best
    }

    private static func resolved(_ kinds: Set<Stage>) -> Stage? {
        guard !kinds.isEmpty else { return nil }
        let known = kinds.intersection(classified)
        if kinds.contains(.awake) { return known.isEmpty ? .awake : .unknown }
        if known.count == 1 { return known.first }
        if known.count > 1 || kinds.contains(.sleeping) { return .sleeping }
        return .unknown
    }
}
public enum ImportPolicy {
    // Deletion requires separate explicit confirmation. A later poorer read never erases measured phases.
    public static func shouldWrite(deleted: Bool, oldPhases: Set<String>, candidatePhases: Set<String>, explicitReimport: Bool) -> Bool {
        if deleted { return explicitReimport }
        return oldPhases.isSubset(of: candidatePhases)
    }
}
