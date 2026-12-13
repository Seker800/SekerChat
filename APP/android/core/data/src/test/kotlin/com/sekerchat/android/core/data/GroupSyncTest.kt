package com.sekerchat.android.core.data

import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test

class GroupSyncTest {
    @Test fun automaticRequestsShareSuccessButPullAlwaysReloads() = runBlocking {
        val gate = GroupSync()
        var loads = 0
        val saved = mutableListOf<Int>()
        val ready = CompletableDeferred<Unit>()
        val readers = List(32) {
            launch(start = CoroutineStart.UNDISPATCHED) {
                gate.run(false, { ready.await(); ++loads }) { saved.add(it) }
            }
        }
        val user = launch(start = CoroutineStart.UNDISPATCHED) {
            gate.run(true, { ++loads }) { saved.add(it) }
        }
        ready.complete(Unit)
        readers.joinAll()
        user.join()
        assertEquals(listOf(1, 2), saved)
        gate.run(false, { ++loads }) { saved.add(it) }
        assertEquals(3, loads)
    }

    @Test fun logoutRejectsLateResultsAndQueuedLoads() = runBlocking {
        val gate = GroupSync()
        val resume = CompletableDeferred<Unit>()
        var loads = 0
        val readers = List(2) {
            launch(start = CoroutineStart.UNDISPATCHED) {
                gate.run(false, { loads++; resume.await() }) { fail("stale group list") }
            }
        }
        gate.reset()
        resume.complete(Unit)
        readers.joinAll()
        assertTrue(readers.all { it.isCancelled })
        assertEquals(1, loads)
    }

    @Test fun failureAllowsNextWaitingCallerToRetry() = runBlocking {
        val gate = GroupSync()
        var saved = false
        val resume = CompletableDeferred<Unit>()
        val first = launch(start = CoroutineStart.UNDISPATCHED) {
            val failed = operationResult { gate.run<Unit>(false, { resume.await(); error("offline") }) { fail() } }
            assertTrue(failed.isFailure)
        }
        val second = launch(start = CoroutineStart.UNDISPATCHED) {
            gate.run(false, { true }) { saved = it }
        }
        resume.complete(Unit)
        joinAll(first, second)
        assertTrue(saved)
    }
}
