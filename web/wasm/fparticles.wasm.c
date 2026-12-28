/*
 * The core as WebAssembly: compiled as a single file, with a small memory manager for an
 * environment without a standard library. To build: node web/wasm/build.mjs
 */
#include "../../core/fparticles.c"

typedef struct block {
	size_t size;
	struct block *next;
} block;

#define HEAD 16
static uint32_t top;     /* end of the used memory */
static block *released;  /* blocks given back */

/* Start of memory; JavaScript calls this once at setup. */
void fp_heap(uint32_t start) { top = start; }

void *malloc(size_t size) {
	size = (size + 15) & ~(size_t)15;
	for (block **at = &released; *at; at = &(*at)->next) {
		block *found = *at;
		/* A very large block is not used for a small job; it would go to waste. */
		if (found->size < size || found->size / 2 > size) continue;
		*at = found->next;
		return (char *)found + HEAD;
	}
	const uint64_t end = (uint64_t)top + HEAD + size;
	const uint64_t have = (uint64_t)__builtin_wasm_memory_size(0) << 16;
	if (end > 0xffff0000u) return NULL;
	if (end > have && __builtin_wasm_memory_grow(0, (size_t)((end - have + 65535) >> 16)) == (size_t)-1) return NULL;
	block *made = (block *)(uintptr_t)top;
	made->size = size;
	top = (uint32_t)end;
	return (char *)made + HEAD;
}

void free(void *pointer) {
	if (!pointer) return;
	block *back = (block *)((char *)pointer - HEAD);
	if ((uint32_t)(uintptr_t)pointer + back->size == top) {
		top = (uint32_t)(uintptr_t)back;
		return;
	}
	back->next = released;
	released = back;
}

/* For JavaScript: room for the points, and giving it back. */
void *fp_alloc(size_t size) { return malloc(size); }
void fp_free(void *pointer) { free(pointer); }
