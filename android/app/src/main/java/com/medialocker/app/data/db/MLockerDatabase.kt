package com.medialocker.app.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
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
    exportSchema = false,
)
abstract class MLockerDatabase : RoomDatabase() {
    abstract fun dao(): MLockerDao

    companion object {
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
