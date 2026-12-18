package com.helpdesk.backend.it

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.helpdesk.backend.security.JwtService
import com.helpdesk.backend.user.Role
import com.helpdesk.backend.user.User
import com.helpdesk.backend.user.UserRepository
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.testcontainers.containers.PostgreSQLContainer
import java.util.UUID

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
abstract class IntegrationTestBase {

    companion object {
        val POSTGRES: PostgreSQLContainer<*> = PostgreSQLContainer("postgres:16-alpine").apply { start() }

        @JvmStatic
        @DynamicPropertySource
        fun props(r: DynamicPropertyRegistry) {
            r.add("spring.datasource.url", POSTGRES::getJdbcUrl)
            r.add("spring.datasource.username", POSTGRES::getUsername)
            r.add("spring.datasource.password", POSTGRES::getPassword)
        }
    }

    @Autowired lateinit var mvc: MockMvc
    @Autowired lateinit var users: UserRepository
    @Autowired lateinit var jwt: JwtService
    @Autowired lateinit var json: ObjectMapper

    protected fun newUser(role: Role = Role.USER, enabled: Boolean = true): User =
        users.saveAndFlush(User().apply {
            email = "u-${UUID.randomUUID()}@test.local"
            passwordHash = "hash"
            displayName = "Test $role"
            this.role = role
            this.enabled = enabled
        })

    protected fun bearer(user: User): String = "Bearer " + jwt.issueAccessToken(user)

    protected fun call(
        method: HttpMethod,
        url: String,
        user: User?,
        body: String? = null,
        expect: Int = 200,
    ): JsonNode {
        val req = MockMvcRequestBuilders.request(method, url).contentType(MediaType.APPLICATION_JSON)
        user?.let { req.header("Authorization", bearer(it)) }
        body?.let { req.content(it) }
        val text = mvc.perform(req)
            .andExpect(status().`is`(expect))
            .andReturn().response.contentAsString
        return if (text.isBlank()) json.createObjectNode() else json.readTree(text)
    }

    protected fun createTicket(author: User, title: String = "VPN"): JsonNode =
        call(HttpMethod.POST, "/api/v1/tickets", author, """{"title":"$title","description":"не работает"}""", 201)
}