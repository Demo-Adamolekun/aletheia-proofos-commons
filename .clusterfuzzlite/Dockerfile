FROM gcr.io/oss-fuzz-base/base-builder-javascript
COPY . $SRC/aletheia-proofos-commons
COPY ./.clusterfuzzlite/build.sh $SRC/
RUN chmod +x $SRC/build.sh
WORKDIR $SRC/aletheia-proofos-commons
