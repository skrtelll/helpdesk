package com.helpdesk.backend.analytics

import com.zaxxer.hikari.HikariDataSource
import jakarta.annotation.PreDestroy
import org.springframework.beans.factory.annotation.Value
import org.springframework.dao.DataAccessResourceFailureException
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Component

@Component
class AnalyticsDatabase(
    @Value("\${ANALYTICS_JDBC_URL:}") private val url: String,
    @Value("\${ANALYTICS_READ_USER:}") private val username: String,
    @Value("\${ANALYTICS_READ_PASSWORD:}") private val password: String,
) {
    // Keep this pool separate from Spring Boot's operational DataSource and Flyway.
    private val pool = lazy {
        if (url.isBlank() || username.isBlank()) {
            throw DataAccessResourceFailureException("Analytics database is not configured")
        }
        HikariDataSource().apply {
            jdbcUrl = url
            this.username = this@AnalyticsDatabase.username
            this.password = this@AnalyticsDatabase.password
            poolName = "helpdesk-analytics"
            maximumPoolSize = 3
            minimumIdle = 0
            isReadOnly = true
            connectionTimeout = 3_000
            initializationFailTimeout = -1
        }
    }

    val jdbc by lazy {
        NamedParameterJdbcTemplate(pool.value).apply { jdbcTemplate.queryTimeout = 5 }
    }

    @PreDestroy
    fun close() {
        if (pool.isInitialized()) pool.value.close()
    }
}
