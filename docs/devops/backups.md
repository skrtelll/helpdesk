# Резервное копирование PostgreSQL в Databasus

Databasus работает отдельно от Compose-проекта HelpDesk. Он подключается к
`main_postgres:5432` через сеть `pg`. Настройки хранилища, расписания и уведомлений
управляются в Databasus. Для резервного копирования в GitHub Actions секреты не нужны.

| База | Что восстанавливаем | Наблюдаемое время ежедневной копии по журналу Databasus |
|---|---|---|
| `helpdesk` | Заявки, пользователи, комментарии, история и версии Flyway | 01:35 |
| `helpdesk_analytics` | Схема `analytics`, факты, витрины и контрольные точки ETL | 01:40 |

Метабаза Airflow обслуживается отдельно. Два запуска не образуют единый снимок.
Для согласованной пары остановите запись в обе базы, дождитесь завершения ETL
и запустите обе копии вручную.

## Настройка и контроль

1. В Databasus проверьте два подключения PostgreSQL 16 по именам баз из таблицы.
   При переносе создайте недостающие подключения. Проверьте доступ к данным всех схем
   и последовательностям, включая новые объекты после миграций.
2. Для каждой базы включите ежедневный логический бэкап. Целевой срок хранения
   по прежней политике — 14 дней. Сверьте его с фактическим значением в Databasus.
   На текущем сервере файлы есть в локальном хранилище `/databasus-data/backups`
   внутри контейнера. Для защиты от потери хоста храните ещё одну копию вне сервера.
3. Подключите уведомления об ошибках для обеих баз. Проверяйте время последнего
   успеха, размер копии и свободное место. Если копия старше 25 часов, проверьте
   расписание, доступ к PostgreSQL, хранилище и журнал задания.
4. Для ручной проверки откройте нужную базу в Databasus, запустите резервное
   копирование и дождитесь успешной записи в истории. Повторите для второй базы.
   После изменения настроек выполните пробное восстановление.

## Переход при следующем релизе

До релиза убедитесь, что для обеих баз есть свежие читаемые архивы Databasus.
При штатном деплое `docker compose up -d --remove-orphans` удалит старый контейнер
`helpdesk-db-backup-1` в проекте `helpdesk`. Databasus продолжит работать отдельно.
Старые архивы в MinIO сохранятся. После отключения прежней очистки проверьте срок
их хранения в MinIO. После проверки следующей пары копий удалите неиспользуемые
секреты `S3_ACCESS_KEY`, `S3_SECRET_KEY` из GitHub и отзовите выделенные ключи,
если они больше нигде не используются. Синхронизируйте [правила мониторинга](monitoring.md)
на сервере, включая удаление старого правила Loki `HelpdeskBackupFailed`.

## Восстановление двух баз

Выберите два успешных запуска за один период. Скачайте из Databasus архивы
PostgreSQL custom format на защищённый сервер с Docker и сетью `pg`.
Для зашифрованных копий предварительно получите расшифрованный архив.
В Bash задайте пути к обоим файлам и проверьте оглавления.

```bash
set -e
app=/secure/helpdesk.dump
etl=/secure/helpdesk_analytics.dump
docker run --rm -i postgres:16-alpine pg_restore -l < "$app" | grep 'TABLE DATA public tickets '
docker run --rm -i postgres:16-alpine pg_restore -l < "$etl" | grep 'TABLE DATA analytics fact_tickets '
```

Администратор PostgreSQL создаёт **пустые** проверочные базы в том же кластере.
Роли и членство должны существовать заранее (см. [Airflow](airflow.md)).

```sql
CREATE DATABASE helpdesk_check OWNER helpdesk_user;
CREATE DATABASE helpdesk_analytics_check OWNER helpdesk_etl;
REVOKE CONNECT, TEMPORARY ON DATABASE helpdesk_check FROM PUBLIC;
REVOKE CONNECT, TEMPORARY ON DATABASE helpdesk_analytics_check FROM PUBLIC;
GRANT CONNECT ON DATABASE helpdesk_analytics_check TO helpdesk_user;
```

Восстановите оба архива с сохранением владельцев и прав. При ошибке остановитесь,
устраните причину и повторите на чистых базах.

```bash
read -rsp 'Пароль helpdesk_user: ' PGPASSWORD
export PGPASSWORD
pgclient() {
  docker run --rm -i --network pg -e PGPASSWORD -e PGHOST=main_postgres \
    -e PGUSER=helpdesk_user postgres:16-alpine "$@"
}
pgclient pg_restore -1 -d helpdesk_check < "$app"
pgclient pg_restore -1 -d helpdesk_analytics_check < "$etl"
pgclient psql -v ON_ERROR_STOP=1 -d helpdesk_check -c 'SELECT count(*) FROM public.tickets'
pgclient psql -v ON_ERROR_STOP=1 -d helpdesk_analytics_check \
  -c 'SELECT count(*) FROM analytics.fact_tickets' -c 'TABLE analytics.etl_watermark'
unset PGPASSWORD
```

Сверьте объёмы и даты с ожидаемыми на момент копирования. Если контрольная точка
ETL опережает восстановленный источник, выберите более ранний аналитический дамп
и повторите [проверки аналитики](../../analytics/README.md) после загрузки.

### Переключение production

1. Сохраните текущие базы для отката. На сервере остановите запись. В Databasus временно приостановите расписания обеих баз и дождитесь завершения активных копий.

   ```bash
   cd /opt/helpdesk
   docker compose -f docker-compose.yml -f docker-compose.prod.yml stop airflow-scheduler airflow-worker backend
   ```

2. Проверьте отсутствие подключений к четырём базам и конфликтов имён.
   Из базы `postgres` администратор переключает обе базы одной транзакцией.

   ```sql
   BEGIN;
   ALTER DATABASE helpdesk RENAME TO helpdesk_old;
   ALTER DATABASE helpdesk_analytics RENAME TO helpdesk_analytics_old;
   ALTER DATABASE helpdesk_check RENAME TO helpdesk;
   ALTER DATABASE helpdesk_analytics_check RENAME TO helpdesk_analytics;
   COMMIT;
   ```

3. Восстановите права уровня БД по [README](../../README.md) и [Airflow](airflow.md),
   включая ограничения для PUBLIC. Запустите deploy.yml совместимой версии.
   Проверьте healthcheck, открытие заявки, успешный ETL, проверки качества. Возобновите оба расписания Databasus и проверьте свежие копии обеих БД. До приёмки ограничьте запись. Для отката остановите те же сервисы,
   переименуйте восстановленные базы в свободные имена и верните прежние имена
   обеим базам `*_old`. После приёмки удалите временные копии согласно политике хранения.
