package vector

import (
	"encoding/binary"
	"errors"
	"math"
)

// ErrInvalidVector is returned for vectors without direction (e.g. empty or with only zeros).
var ErrInvalidVector = errors.New("vector: empty or invalid vector")

// Encode normalizes the vector and serializes it as little-endian float32 numbers
// (aka. the format of sqlite-vec).
func Encode(values []float64) ([]byte, error) {
	var sum float64
	for _, v := range values {
		sum += v * v
	}

	norm := math.Sqrt(sum)
	if norm == 0 || math.IsNaN(norm) || math.IsInf(norm, 0) {
		return nil, ErrInvalidVector
	}

	result := make([]byte, 0, 4*len(values))
	for _, v := range values {
		result = binary.LittleEndian.AppendUint32(result, math.Float32bits(float32(v/norm)))
	}

	return result, nil
}
