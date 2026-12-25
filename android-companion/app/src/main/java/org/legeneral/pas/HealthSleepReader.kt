package org.legeneral.pas

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

internal object HealthSleepReader {
    val readSleep = HealthPermission.getReadPermission(SleepSessionRecord::class)
    const val readBackground = "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND"
    fun backgroundAvailable(context: Context): Boolean =
        HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE &&
        HealthConnectClient.getOrCreate(context).features.getFeatureStatus(
            HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND
        ) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

    suspend fun canRead(context: Context, background: Boolean): Boolean {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) return false
        val permissions = HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions()
        return AutoSleepPolicy.canReadHealth(background, readSleep in permissions,
            !background || backgroundAvailable(context), readBackground in permissions)
    }

    suspend fun read(context: Context, now: Instant, zone: ZoneId): ImportedNight? {
        val client = HealthConnectClient.getOrCreate(context)
        val start = now.atZone(zone).toLocalDate().minusDays(2).atStartOfDay(zone).toInstant()
        val sessions = mutableListOf<SleepWindow>()
        var next: String? = null
        do {
            val response = client.readRecords(ReadRecordsRequest(
                SleepSessionRecord::class, TimeRangeFilter.between(start, now), pageToken = next,
            ))
            for (record in response.records) {
                val stages = record.stages.map { stage ->
                    val type = when (stage.stage) {
                        SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_OUT_OF_BED,
                        SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> "awake"
                        SleepSessionRecord.STAGE_TYPE_LIGHT -> "light"
                        SleepSessionRecord.STAGE_TYPE_DEEP -> "deep"
                        SleepSessionRecord.STAGE_TYPE_REM -> "rem"
                        SleepSessionRecord.STAGE_TYPE_SLEEPING -> "sleeping"
                        else -> "unknown"
                    }
                    StageWindow(stage.startTime, stage.endTime, type)
                }
                val awakeSeconds = stages.filter { it.type == "awake" }.sumOf { Duration.between(it.start, it.end).seconds.coerceAtLeast(0) }
                val asleepMinutes = (Duration.between(record.startTime, record.endTime).seconds - awakeSeconds) / 60
                sessions += SleepWindow(record.startTime, record.endTime, asleepMinutes,
                    SleepSync.stageMinutes(record.startTime, record.endTime, stages),
                    SleepSync.timeline(record.startTime, record.endTime, stages),
                    if (record.metadata.dataOrigin.packageName == "com.urbandroid.sleep") "sleep-as-android" else null)
            }
            next = response.pageToken
        } while (!next.isNullOrEmpty())
        return SleepSync.latest(sessions, now, zone)
    }

}
