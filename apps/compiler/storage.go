package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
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

// projects lists a project's saved sources.
type projects interface {
	files(ctx context.Context, projectID string) ([]savedFile, error)
}

var errNotFound = errors.New("object not found")

// objects is one storage bucket.
type objects interface {
	get(ctx context.Context, key string) (io.ReadCloser, int64, error)
	put(ctx context.Context, key string, body io.Reader, size int64) error
}

// projectNode is a row of the app's project_node table.
type projectNode struct {
	id, parentID, name, kind string
	objectKey                string
	size                     int64
}

var emptyHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

// sourceHash reads the SHA-256 that names a saved source's object, as the
// app's sourceHashFromKey does.
var sourceHash = regexp.MustCompile(`(?:^|-)([0-9a-f]{64})$`)

// savedFiles turns the file tree into project paths, as the app's
// projectNodePaths does: a single root folder is the project itself.
func savedFiles(projectID string, nodes []projectNode) ([]savedFile, error) {
	byID := make(map[string]projectNode, len(nodes))
	var roots []projectNode
	for _, node := range nodes {
		byID[node.id] = node
		if node.parentID == "" {
			roots = append(roots, node)
		}
	}
	root := ""
	if len(roots) == 1 && roots[0].kind == "folder" {
		root = roots[0].id
	}
	prefix := "projects/" + projectID + "/sources/"
	var files []savedFile
	for _, node := range nodes {
		if node.kind == "folder" {
			continue
		}
		segments := []string{node.name}
		visited := map[string]bool{node.id: true}
		for parent := node.parentID; parent != "" && parent != root && !visited[parent]; {
			visited[parent] = true
			folder, found := byID[parent]
			if !found {
				break
			}
			segments = append([]string{folder.name}, segments...)
			parent = folder.parentID
		}
		file, err := sourceFile(prefix, strings.Join(segments, "/"), node.objectKey, node.size)
		if err != nil {
			return nil, err
		}
		files = append(files, file)
	}
	return files, nil
}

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

// sourceEntry is one saved source as the app read it when the build was
// asked for, so the compiler need not read the project again.
type sourceEntry struct {
	Path string `json:"path"`
	Key  string `json:"key"`
	Size int64  `json:"size"`
}

// listedFiles checks the sources a job lists as savedFiles checks rows.
func listedFiles(projectID string, entries []sourceEntry) ([]savedFile, error) {
	prefix := "projects/" + projectID + "/sources/"
	files := make([]savedFile, 0, len(entries))
	for _, entry := range entries {
		file, err := sourceFile(prefix, entry.Path, entry.Key, entry.Size)
		if err != nil {
			return nil, &httpError{status: 400, message: "Invalid compile job"}
		}
		files = append(files, file)
	}
	return files, nil
}

type postgresProjects struct{ pool *pgxpool.Pool }

func (p postgresProjects) files(ctx context.Context, projectID string) ([]savedFile, error) {
	rows, err := p.pool.Query(ctx, `
		SELECT n.id::text, coalesce(n.parent_id::text, ''), n.name, n.kind::text,
		       coalesce(n.object_key, ''), n.size_bytes
		FROM project_node n JOIN project p ON p.id = n.project_id
		WHERE n.project_id = $1 AND n.deleted_at IS NULL AND p.deleted_at IS NULL`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var nodes []projectNode
	for rows.Next() {
		var node projectNode
		if err := rows.Scan(&node.id, &node.parentID, &node.name, &node.kind, &node.objectKey, &node.size); err != nil {
			return nil, err
		}
		nodes = append(nodes, node)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return savedFiles(projectID, nodes)
}

type bucket struct {
	client *minio.Client
	name   string
}

// newBuckets connects to R2, or to any S3 API such as MinIO in development.
func newBuckets(endpoint, accessKey, secretKey, region string, names ...string) ([]objects, error) {
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Host == "" {
		return nil, fmt.Errorf("S3_ENDPOINT_URL_S3 must be a URL, not %q", endpoint)
	}
	secure := parsed.Scheme == "https"
	transport, err := minio.DefaultTransport(secure)
	if err != nil {
		return nil, err
	}
	// Every slot may have storageConcurrency requests in flight; keep their
	// connections for the next compile instead of handshaking again.
	transport.MaxIdleConnsPerHost = 4 * storageConcurrency
	client, err := minio.New(parsed.Host, &minio.Options{
		Creds:        credentials.NewStaticV4(accessKey, secretKey, ""),
		Secure:       secure,
		Region:       region,
		BucketLookup: minio.BucketLookupPath,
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
