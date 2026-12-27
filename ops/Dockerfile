# Same PostgreSQL version as the database, plus rsync for the uploaded papers
FROM postgres:16-alpine
RUN apk add --no-cache rsync
COPY backup.sh /usr/local/bin/backup
RUN chmod +x /usr/local/bin/backup
ENTRYPOINT ["backup"]
CMD ["daily"]
