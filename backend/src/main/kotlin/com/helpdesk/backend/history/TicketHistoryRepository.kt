package com.helpdesk.backend.history

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.util.UUID

interface TicketHistoryRepository : JpaRepository<TicketHistory, UUID> {

    fun findByTicketIdOrderByCreatedAtAsc(ticketId: UUID): List<TicketHistory>

    /**
     * История заявки с фильтром видимости внутри одного SQL-запроса.
     *
     * Событие COMMENT_ADDED хранит id комментария в new_value. Для пользователя (includeInternal = false)
     * такие события по внутренним комментариям исключаются. Комментарий и его событие фиксируются
     * в одной транзакции, поэтому отдельный снимок комментариев и гонка между запросами невозможны.
     */
    @Query(
        value = """
            select h.* from ticket_history h
            where h.ticket_id = :ticketId
              and (:includeInternal = true
                   or h.event_type <> 'COMMENT_ADDED'
                   or not exists (
                       select 1 from comments c
                       where cast(c.id as varchar) = h.new_value
                         and c.internal = true))
            order by h.created_at
        """,
        nativeQuery = true,
    )
    fun findVisibleHistory(
        @Param("ticketId") ticketId: UUID,
        @Param("includeInternal") includeInternal: Boolean,
    ): List<TicketHistory>
}
