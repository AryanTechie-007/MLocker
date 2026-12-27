package com.medialocker.app.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [
        UserMediaEntity::class,
        MediaSourceEntity::class,
        CollectionEntity::class,
        CollectionItemEntity::class,
        ActivitySessionEntity::class,
        SyncOutboxEntity::class,
        SyncTombstoneEntity::class,
        SyncIdAliasEntity::class,
        MediaProviderRefEntity::class,
        MediaUnitEntity::class,
        MediaEventEntity::class,
    ],
    version = 2,
    exportSchema = true,
)
abstract class MLockerDatabase : RoomDatabase() {
    abstract fun dao(): MLockerDao

    companion object {
        val MIGRATION_1_2: Migration = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `user_media` ADD COLUMN `repeatCount` INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE `user_media` ADD COLUMN `lastActivityAtMs` INTEGER")

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS `media_provider_refs` (
                        `id` TEXT NOT NULL,
                        `userMediaId` TEXT NOT NULL,
                        `provider` TEXT NOT NULL,
                        `externalId` TEXT NOT NULL,
                        `url` TEXT,
                        `isPrimary` INTEGER NOT NULL,
                        `createdAtMs` INTEGER NOT NULL,
                        `updatedAtMs` INTEGER NOT NULL,
                        PRIMARY KEY(`id`),
                        FOREIGN KEY(`userMediaId`) REFERENCES `user_media`(`id`) ON UPDATE CASCADE ON DELETE CASCADE
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_media_provider_refs_provider_externalId` ON `media_provider_refs` (`provider`, `externalId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_media_provider_refs_userMediaId` ON `media_provider_refs` (`userMediaId`)")

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS `media_units` (
                        `id` TEXT NOT NULL,
                        `userMediaId` TEXT NOT NULL,
                        `unitKey` TEXT NOT NULL,
                        `kind` TEXT NOT NULL,
                        `number` INTEGER NOT NULL,
                        `parentUnitId` TEXT,
                        `name` TEXT,
                        `releaseDateMs` INTEGER,
                        `durationMinutes` INTEGER,
                        `createdAtMs` INTEGER NOT NULL,
                        `updatedAtMs` INTEGER NOT NULL,
                        `deletedAtMs` INTEGER,
                        PRIMARY KEY(`id`),
                        FOREIGN KEY(`userMediaId`) REFERENCES `user_media`(`id`) ON UPDATE CASCADE ON DELETE CASCADE
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_media_units_userMediaId_unitKey` ON `media_units` (`userMediaId`, `unitKey`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_media_units_userMediaId_kind_number` ON `media_units` (`userMediaId`, `kind`, `number`)")

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS `media_events` (
                        `id` TEXT NOT NULL,
                        `userMediaId` TEXT NOT NULL,
                        `unitId` TEXT,
                        `type` TEXT NOT NULL,
                        `cycle` INTEGER NOT NULL,
                        `rating` REAL,
                        `progressValue` REAL,
                        `note` TEXT,
                        `occurredAtMs` INTEGER NOT NULL,
                        `originDeviceId` TEXT NOT NULL,
                        `createdAtMs` INTEGER NOT NULL,
                        `deletedAtMs` INTEGER,
                        PRIMARY KEY(`id`),
                        FOREIGN KEY(`userMediaId`) REFERENCES `user_media`(`id`) ON UPDATE CASCADE ON DELETE CASCADE,
                        FOREIGN KEY(`unitId`) REFERENCES `media_units`(`id`) ON UPDATE CASCADE ON DELETE SET NULL
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_media_events_userMediaId_occurredAtMs` ON `media_events` (`userMediaId`, `occurredAtMs`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_media_events_occurredAtMs` ON `media_events` (`occurredAtMs`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_media_events_unitId` ON `media_events` (`unitId`)")
            }
        }

        /**
         * Ordered Room migrations registered for every schema bump.
         * Never call fallbackToDestructiveMigration() — preserve user history on every upgrade.
         */
        val ALL_MIGRATIONS: Array<Migration> = arrayOf(MIGRATION_1_2)

        @Volatile
        private var INSTANCE: MLockerDatabase? = null

        fun getInstance(context: Context): MLockerDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    MLockerDatabase::class.java,
                    "mlocker_android.db",
                )
                    .setJournalMode(JournalMode.WRITE_AHEAD_LOGGING)
                    .addMigrations(*ALL_MIGRATIONS)
                    .addCallback(object : Callback() {
                        override fun onOpen(db: SupportSQLiteDatabase) {
                            super.onOpen(db)
                            db.execSQL("PRAGMA foreign_keys = ON")
                        }
                    })
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
