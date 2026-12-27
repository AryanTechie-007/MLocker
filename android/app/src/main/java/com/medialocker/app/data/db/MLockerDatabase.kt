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
    ],
    version = 1,
    exportSchema = true,
)
abstract class MLockerDatabase : RoomDatabase() {
    abstract fun dao(): MLockerDao

    companion object {
        /**
         * Ordered Room migrations registered for every schema bump starting with v4.0.
         * Never call fallbackToDestructiveMigration() — preserve user history on every upgrade.
         */
        val ALL_MIGRATIONS: Array<Migration> = emptyArray()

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
