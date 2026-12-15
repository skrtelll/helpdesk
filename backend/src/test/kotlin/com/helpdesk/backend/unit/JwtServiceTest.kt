package com.helpdesk.backend.unit

import com.helpdesk.backend.security.JwtService
import com.helpdesk.backend.user.Role
import com.helpdesk.backend.user.User
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.time.Instant
import java.util.UUID

class JwtServiceTest {

    private val secret = "unit-test-secret-long-enough-for-hs256-signature-0123456789"
    private val jwt = JwtService(secret, 3600)

    private fun user(): User = User().apply {
        id = UUID.randomUUID()
        email = "user@test.local"
        passwordHash = "hash"
        displayName = "User"
        role = Role.USER
        enabled = true
    }

    @Test
    fun issuedTokenReturnsUserId() {
        val user = user()
        val token = jwt.issueAccessToken(user)
        assertThat(jwt.parseUserId(token)).isEqualTo(user.id)
    }

    @Test
    fun tamperedTokenIsRejected() {
        val token = jwt.issueAccessToken(user())
        val tampered = token.dropLast(4) + "AAAA"
        assertThat(jwt.parseUserId(tampered)).isNull()
    }

    @Test
    fun expiredTokenIsRejected() {
        // Выпущен 2 часа назад при TTL 1 час — уже истёк
        val token = jwt.issueAccessToken(user(), Instant.now().minusSeconds(7200))
        assertThat(jwt.parseUserId(token)).isNull()
    }

    @Test
    fun tokenSignedWithOtherSecretIsRejected() {
        val foreign = JwtService("another-secret-that-is-also-long-enough-for-hs256-abcdefgh", 3600)
        val token = foreign.issueAccessToken(user())
        assertThat(jwt.parseUserId(token)).isNull()
    }

    @Test
    fun garbageStringIsRejected() {
        assertThat(jwt.parseUserId("not-a-jwt")).isNull()
    }
}