package handler

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

type organizationItem struct {
	ID          int64  `json:"id"`
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Description string `json:"description"`
	RoomCount   int    `json:"room_count"`
	IsActive    bool   `json:"is_active,omitempty"`
}

type UserOrgItem struct {
	organizationItem
	OrgRole string `json:"org_role"`
}

type UserOrgsResponse struct {
	UserID        int64         `json:"user_id"`
	Email         string        `json:"email"`
	IsSuperAdmin  bool          `json:"is_super_admin"`
	Count         int           `json:"count"`
	Organizations []UserOrgItem `json:"organizations"`
}

// listOrganizations uses the same membership rule for both organization lists.
func listOrganizations(c *gin.Context, db *sql.DB) ([]UserOrgItem, error) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	rows, err := db.QueryContext(ctx, `
		SELECT o.id, o.slug, o.name, COALESCE(o.description, ''),
		       CASE WHEN $2 THEN 'SUPER_ADMIN' ELSE m.org_role END,
		       (SELECT COUNT(*) FROM rooms r WHERE r.organization_id = o.id AND r.is_active)
		FROM organizations o
		LEFT JOIN organization_members m ON m.organization_id = o.id AND m.user_id = $1
		WHERE o.is_active AND ($2 OR m.user_id IS NOT NULL)
		ORDER BY o.id
	`, c.GetInt64("user_id"), c.GetBool("is_super_admin"))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	orgs := make([]UserOrgItem, 0)
	for rows.Next() {
		var item UserOrgItem
		if err := rows.Scan(&item.ID, &item.Slug, &item.Name, &item.Description, &item.OrgRole, &item.RoomCount); err != nil {
			return nil, err
		}
		orgs = append(orgs, item)
	}
	return orgs, rows.Err()
}

// HandleGetUserOrganizations returns the signed-in user's organizations and roles.
func HandleGetUserOrganizations(db *sql.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		orgs, err := listOrganizations(c, db)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "organizations unavailable"})
			return
		}

		c.JSON(http.StatusOK, UserOrgsResponse{
			UserID:        c.GetInt64("user_id"),
			Email:         c.GetString("user_email"),
			IsSuperAdmin:  c.GetBool("is_super_admin"),
			Count:         len(orgs),
			Organizations: orgs,
		})
	}
}

// HandleGetOrganizations returns the scoped catalog used by web room management.
func HandleGetOrganizations(db *sql.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		orgs, err := listOrganizations(c, db)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "organizations unavailable"})
			return
		}

		catalog := make([]organizationItem, 0, len(orgs))
		for _, org := range orgs {
			item := org.organizationItem
			item.IsActive = true
			catalog = append(catalog, item)
		}
		c.JSON(http.StatusOK, gin.H{"organizations": catalog})
	}
}
