package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"regexp"
	"strings"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// savedFile is one source of a project as the app last saved it.
type savedFile struct {
	path string
	hash string
	// Empty for a text file that was never saved, which compiles as empty.
	key  string
	size int64
}

var errNotFound = errors.New("object not found")

// objects is one storage bucket.
type objects interface {
	get(ctx context.Context, key string) (io.ReadCloser, int64, error)
	put(ctx context.Context, key string, body io.Reader, size int64) error
}

var emptyHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

// sourceHash reads the SHA-256 that names a saved source's object, as the
// app's sourceHashFromKey does.
var sourceHash = regexp.MustCompile(`(?:^|-)([0-9a-f]{64})$`)

// sourceFile names a saved source by the hash in its object key. A file with
// no key was never saved and compiles as empty.
func sourceFile(prefix, path, key string, size int64) (savedFile, error) {
	file := savedFile{path: path, hash: emptyHash}
	if key == "" {
		return file, nil
	}
	match := sourceHash.FindStringSubmatch(key[strings.LastIndexByte(key, '/')+1:])
	if !strings.HasPrefix(key, prefix) || match == nil || size < 0 {
		return savedFile{}, fmt.Errorf("source %s has an unexpected object key", path)
	}
	file.hash, file.key, file.size = match[1], key, size
	return file, nil
}

// sourceEntry is one saved source as the app read it when the compile or
// prewarm was asked for. The app sends every source: the compiler has no
// other way to list a project.
type sourceEntry struct {
	Path string `json:"path"`
	Key  string `json:"key"`
	Size int64  `json:"size"`
}

// listedFiles checks the sources a request lists. Each object must be one
// of the project's saved sources.
func listedFiles(projectID string, entries []sourceEntry) ([]savedFile, error) {
	prefix := "projects/" + projectID + "/sources/"
	files := make([]savedFile, 0, len(entries))
	for _, entry := range entries {
		file, err := sourceFile(prefix, entry.Path, entry.Key, entry.Size)
		if err != nil {
			return nil, err
		}
		files = append(files, file)
	}
	return files, nil
}

type bucket struct {
	client *minio.Client
	name   string
}

// storageConfig reaches the S3 API that holds both buckets: R2 when hosted,
// MinIO in development.
type storageConfig struct {
	endpoint       string
	region         string
	accessKey      string
	secretKey      string
	forcePathStyle bool
	// Creates missing buckets at startup, so a fresh MinIO volume needs no setup.
	createBuckets bool
}

func newBuckets(config storageConfig, names ...string) ([]objects, error) {
	parsed, err := url.Parse(config.endpoint)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return nil, fmt.Errorf("S3_ENDPOINT must be an HTTP URL, not %q", config.endpoint)
	}
	secure := parsed.Scheme == "https"
	transport, err := minio.DefaultTransport(secure)
	if err != nil {
		return nil, err
	}
	// Every slot may have storageConcurrency requests in flight; keep their
	// connections for the next compile instead of handshaking again.
	transport.MaxIdleConnsPerHost = 4 * storageConcurrency
	lookup := minio.BucketLookupDNS
	if config.forcePathStyle {
		lookup = minio.BucketLookupPath
	}
	client, err := minio.New(parsed.Host, &minio.Options{
		Creds:        credentials.NewStaticV4(config.accessKey, config.secretKey, ""),
		Secure:       secure,
		Region:       config.region,
		BucketLookup: lookup,
		Transport:    transport,
	})
	if err != nil {
		return nil, err
	}
	buckets := make([]objects, len(names))
	for index, name := range names {
		buckets[index] = bucket{client: client, name: name}
	}
	return buckets, nil
}

// createBuckets creates the buckets that do not exist yet.
func createBuckets(ctx context.Context, region string, buckets []objects) error {
	for _, store := range buckets {
		b, ok := store.(bucket)
		if !ok {
			continue
		}
		err := b.client.MakeBucket(ctx, b.name, minio.MakeBucketOptions{Region: region})
		if err != nil {
			if code := minio.ToErrorResponse(err).Code; code != "BucketAlreadyOwnedByYou" && code != "BucketAlreadyExists" {
				return fmt.Errorf("creating bucket %s: %w", b.name, err)
			}
		}
	}
	return nil
}

// get reads an object with one GET. The Client's GetObject would send a HEAD
// first to learn the size: a second round trip for every source and cache.
func (b bucket) get(ctx context.Context, key string) (io.ReadCloser, int64, error) {
	body, info, _, err := minio.Core{Client: b.client}.GetObject(ctx, b.name, key, minio.GetObjectOptions{})
	if err != nil {
		if minio.ToErrorResponse(err).Code == minio.NoSuchKey {
			return nil, 0, errNotFound
		}
		return nil, 0, err
	}
	return body, info.Size, nil
}

func (b bucket) put(ctx context.Context, key string, body io.Reader, size int64) error {
	_, err := b.client.PutObject(ctx, b.name, key, body, size, minio.PutObjectOptions{
		ContentType:      "application/octet-stream",
		DisableMultipart: size < 64*1024*1024,
	})
	return err
}
