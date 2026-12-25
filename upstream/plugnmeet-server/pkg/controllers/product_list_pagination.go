package controllers

import (
	"strconv"

	"github.com/gofiber/fiber/v3"
)

// listPagination describes how a list endpoint should slice its SQL result.
// Paged is false when neither page nor page_size was supplied, preserving the
// legacy full-list response.
type listPagination struct {
	Paged    bool
	Page     int
	PageSize int
}

// parseListPagination normalizes page (>=1) and page_size (default 10,
// clamped to 1..100) for the product list endpoints.
func parseListPagination(c fiber.Ctx) listPagination {
	if c.Query("page") == "" && c.Query("page_size") == "" {
		return listPagination{Paged: false, Page: 1, PageSize: 0}
	}
	page, _ := strconv.Atoi(c.Query("page", "1"))
	pageSize, _ := strconv.Atoi(c.Query("page_size", "10"))
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 10
	}
	return listPagination{Paged: true, Page: page, PageSize: pageSize}
}

// listMeta builds the shared pagination fields of a list response. When the
// request was not paged, page_size is the number of returned rows; the page
// field itself is set by the caller from the model's effective page.
func listMeta(p listPagination, total int64, returned int) fiber.Map {
	pageSize := p.PageSize
	if !p.Paged {
		pageSize = returned
	}
	return fiber.Map{
		"total":     total,
		"page_size": pageSize,
	}
}
