package com.helpdesk.backend.it

import com.helpdesk.backend.comment.CommentRepository
import com.helpdesk.backend.ticket.TicketRepository
import com.helpdesk.backend.ticket.TicketStatus
import com.helpdesk.backend.user.Role
import com.helpdesk.backend.user.User
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.web.client.TestRestTemplate
import org.springframework.data.domain.PageRequest
import org.springframework.http.HttpEntity
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class CommentCloseRaceIT : IntegrationTestBase() {

    @Autowired lateinit var rest: TestRestTemplate
    @Autowired lateinit var tickets: TicketRepository
    @Autowired lateinit var comments: CommentRepository

    private fun entity(user: User, body: String) = HttpEntity(body, HttpHeaders().apply {
        set(HttpHeaders.AUTHORIZATION, bearer(user))
        contentType = MediaType.APPLICATION_JSON
    })

    private fun resolvedTicket(author: User): String {
        val sup = newUser(Role.SUPPORT)
        val id = createTicket(author)["id"].asText()
        call(HttpMethod.POST, "/api/v1/tickets/$id/take", sup, """{"version":0}""")
        call(HttpMethod.PATCH, "/api/v1/tickets/$id/status", sup, """{"status":"RESOLVED","version":1}""")
        return id
    }

    @Test
    fun commentNeverLandsAfterClose() {
        repeat(5) {
            val author = newUser()
            val id = resolvedTicket(author)

            val pool = Executors.newFixedThreadPool(2)
            val start = CountDownLatch(1)
            val closeFuture = pool.submit(Callable<Int> {
                start.await()
                rest.exchange("/api/v1/tickets/$id/close", HttpMethod.POST,
                    entity(author, """{"version":2}"""), String::class.java).statusCode.value()
            })
            val commentFuture = pool.submit(Callable<Int> {
                start.await()
                rest.exchange("/api/v1/tickets/$id/comments", HttpMethod.POST,
                    entity(author, """{"text":"поздний ответ","internal":false}"""), String::class.java).statusCode.value()
            })
            start.countDown()
            val closeCode = closeFuture.get(10, TimeUnit.SECONDS)
            val commentCode = commentFuture.get(10, TimeUnit.SECONDS)
            pool.shutdown()

            assertThat(closeCode).isEqualTo(200)
            assertThat(commentCode).isIn(201, 409)

            val ticketId = UUID.fromString(id)
            val ticket = tickets.findById(ticketId).orElseThrow()
            assertThat(ticket.status).isEqualTo(TicketStatus.CLOSED)
            val closedAt = ticket.closedAt!!

            val lateComments = comments.findByTicketId(ticketId, PageRequest.of(0, 100))
                .content
                .filter { it.createdAt!!.isAfter(closedAt) }
            assertThat(lateComments).isEmpty()
        }
    }
}