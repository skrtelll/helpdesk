package com.helpdesk.backend.ticket

import com.helpdesk.backend.user.User
import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.JpaSpecificationExecutor
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant
import java.util.UUID

interface TicketRepository : JpaRepository<Ticket, UUID>, JpaSpecificationExecutor<Ticket> {

    fun findByNumber(number: String): Ticket?


    @Query(value = "SELECT clock_timestamp()", nativeQuery = true)
    fun dbNow(): java.sql.Timestamp

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from Ticket t where t.id = :id")
    fun findForUpdate(@Param("id") id: UUID): Ticket?

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(
        """
        update Ticket t
           set t.assignee = :assignee,
               t.status = :inProgress,
               t.version = t.version + 1,
               t.updatedAt = :now
         where t.id = :id
           and t.assignee is null
           and t.status = :expected
           and t.version = :version
        """
    )
    fun takeIfUnassigned(
        @Param("id") id: UUID,
        @Param("assignee") assignee: User,
        @Param("expected") expected: TicketStatus,
        @Param("inProgress") inProgress: TicketStatus,
        @Param("version") version: Long,
        @Param("now") now: Instant,
    ): Int


    fun countByStatusIn(statuses: Collection<TicketStatus>): Long

    fun countByPriorityAndStatusIn(priority: Priority, statuses: Collection<TicketStatus>): Long

    fun countByCreatedAtGreaterThanEqual(since: Instant): Long

    fun countByResolvedAtGreaterThanEqual(since: Instant): Long

    @Query(
        value = """
            select avg(extract(epoch from (resolved_at - created_at)) / 60.0)::float8
            from tickets
            where resolved_at is not null
        """,
        nativeQuery = true,
    )
    fun averageResolutionMinutes(): Double?
}