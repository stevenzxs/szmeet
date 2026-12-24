package controllers

import "github.com/gofiber/fiber/v3"

// setNoStoreHeaders marks a response as non-cacheable so browsers and
// intermediate proxies always revalidate against the server. Used on the
// meeting list endpoints because their payloads change immediately after
// actions such as cancelling a scheduled meeting.
func setNoStoreHeaders(c fiber.Ctx) {
	c.Set("Cache-Control", "no-store, no-cache, must-revalidate")
	c.Set("Pragma", "no-cache")
}
