import XCTest
@testable import SleepCore

final class SleepCoreTests: XCTestCase {
    let c: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        return calendar
    }()
    func date(_ value: String) -> Date { ISO8601DateFormatter().date(from: value)! }
    func s(_ stage: Stage, _ start: String, _ end: String, source: String = "watch") -> SleepSample {
        SleepSample(source: source, start: date(start), end: date(end), stage: stage)
    }
    var now: Date { date("2026-12-25T10:00:00Z") }
    func testDetailedNightUsesWakeDateAndAvoidsDoubleCounting() throws {
        let input = [
            s(.inBed,"2026-12-24T23:00:00Z","2026-12-25T07:00:00Z"),
            s(.sleeping,"2026-12-24T23:00:00Z","2026-12-25T07:00:00Z"),
            s(.light,"2026-12-24T23:00:00Z","2026-12-25T02:00:00Z"),
            s(.deep,"2026-12-25T02:00:00Z","2026-12-25T04:00:00Z"),
            s(.awake,"2026-12-25T04:00:00Z","2026-12-25T04:15:00Z"),
            s(.rem,"2026-12-25T04:15:00Z","2026-12-25T07:00:00Z"),
            s(.rem,"2026-12-25T04:15:00Z","2026-12-25T07:00:00Z"),
            s(.sleeping,"2026-12-24T23:00:00Z","2026-12-25T07:00:00Z",source:"phone")
        ]
        let n = try XCTUnwrap(NightNormalizer.latest(input,now:now,calendar:c))
        XCTAssertEqual(n.day,"2026-12-25"); XCTAssertEqual(n.night,465)
        XCTAssertEqual(n.light,180); XCTAssertEqual(n.deep,120); XCTAssertEqual(n.rem,165)
        XCTAssertEqual(n.awake,15); XCTAssertEqual(n.inBed,480)
        XCTAssertEqual(n.timeline.map(\.stage),[.light,.deep,.awake,.rem])
        XCTAssertEqual(n.timeline.last?.endOffsetSeconds,28800)
    }
    func testDurationOnlyAndInBedOnlyNeverInventPhases() throws {
        let sleep = s(.sleeping,"2026-12-24T23:00:00Z","2026-12-25T07:00:00Z")
        let n = try XCTUnwrap(NightNormalizer.latest([sleep],now:now,calendar:c))
        XCTAssertEqual(n.night,480); XCTAssertNil(n.light); XCTAssertNil(n.deep); XCTAssertNil(n.rem)
        XCTAssertNil(n.awake); XCTAssertNil(n.inBed); XCTAssertTrue(n.timeline.isEmpty)
        XCTAssertNil(NightNormalizer.latest([s(.inBed,"2026-12-24T23:00:00Z","2026-12-25T07:00:00Z")],now:now,calendar:c))
    }
    func testConflictingStagesStayUnknownAndGapsStayUnmeasured() throws {
        let n = try XCTUnwrap(NightNormalizer.latest([
            s(.light,"2026-12-24T23:00:00Z","2026-12-25T02:00:00Z"),
            s(.deep,"2026-12-25T01:00:00Z","2026-12-25T03:00:00Z"),
            s(.rem,"2026-12-25T04:00:00Z","2026-12-25T07:00:00Z")
        ],now:now,calendar:c))
        XCTAssertEqual(n.night,420); XCTAssertEqual(n.light,120); XCTAssertEqual(n.deep,60); XCTAssertEqual(n.rem,180)
        XCTAssertEqual(n.timeline.map(\.stage),[.light,.sleeping,.deep,.rem])
        XCTAssertGreaterThan(n.timeline.last!.startOffsetSeconds,n.timeline[2].endOffsetSeconds)
        XCTAssertNil(n.awake)
    }
    func testIgnoresNapsFutureAndOldRecords() throws {
        let n = try XCTUnwrap(NightNormalizer.latest([
            s(.light,"2026-12-23T23:00:00Z","2026-12-24T06:00:00Z"),
            s(.light,"2026-12-24T23:00:00Z","2026-12-25T06:00:00Z"),
            s(.sleeping,"2026-12-25T08:30:00Z","2026-12-25T09:00:00Z"),
            s(.rem,"2026-12-25T08:30:00Z","2026-12-25T12:00:00Z")
        ],now:now,calendar:c))
        XCTAssertEqual(n.day,"2026-12-25"); XCTAssertEqual(n.night,420)
        XCTAssertEqual(n.end,date("2026-12-25T06:00:00Z"))
    }
    func testImportConsentDeletionAndLostPhases() {
        XCTAssertFalse(ImportPolicy.shouldWrite(deleted:true,oldPhases:[],candidatePhases:["rem"],explicitReimport:false))
        XCTAssertTrue(ImportPolicy.shouldWrite(deleted:true,oldPhases:[],candidatePhases:["rem"],explicitReimport:true))
        XCTAssertFalse(ImportPolicy.shouldWrite(deleted:false,oldPhases:["deep","rem"],candidatePhases:["rem"],explicitReimport:false))
        XCTAssertTrue(ImportPolicy.shouldWrite(deleted:false,oldPhases:["rem"],candidatePhases:["rem","deep"],explicitReimport:false))
    }
}
