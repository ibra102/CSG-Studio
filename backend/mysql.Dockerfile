FROM mysql:8.4

COPY --chmod=0755 mysql-entrypoint.sh /usr/local/bin/csg-mysql-entrypoint.sh
COPY sql/001-users.sql sql/002-designs.sql sql/003-google.sql /docker-entrypoint-initdb.d/

ENTRYPOINT ["/usr/local/bin/csg-mysql-entrypoint.sh"]
CMD ["mysqld"]
