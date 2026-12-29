FROM mysql:8.4

COPY --chmod=0755 mysql-entrypoint.sh /usr/local/bin/csg-mysql-entrypoint.sh
COPY sql/001-users.sql /docker-entrypoint-initdb.d/001-users.sql

ENTRYPOINT ["/usr/local/bin/csg-mysql-entrypoint.sh"]
CMD ["mysqld"]
