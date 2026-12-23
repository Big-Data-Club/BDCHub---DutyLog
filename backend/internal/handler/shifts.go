package handler

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/Big-Data-Club/BDCHub-DutyLog/backend/internal/model"
	"github.com/gin-gonic/gin"
)

// HandleStartShift starts a duty shift for a staff member in a room.
// POST /api/v1/rooms/:room_id/shift/start
func HandleStartShift(db *sql.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req model.StartShiftRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Cần chọn ca đã đăng ký."})
			return
		}

		userID := c.GetInt64("user_id")
		if userID <= 0 {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Vui lòng đăng nhập lại."})
			return
		}
		roomID := c.Param("room_id")
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()

		fail := func() {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Không thể bắt đầu ca. Vui lòng thử lại."})
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			fail()
			return
		}
		defer tx.Rollback()
		// Use the same per-user lock as booking to serialize concurrent starts.
		if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock($1)`, userID); err != nil {
			fail()
			return
		}

		now := time.Now().UTC()
		var orgID int64
		var inWindow bool
		var name, email string
		err = tx.QueryRowContext(ctx, `
			SELECT b.organization_id,
			       ($4::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh') >= b.duty_date + s.starts_at
			       AND ($4::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh') < b.duty_date + s.ends_at,
			       COALESCE(NULLIF(m.full_name, ''), NULLIF(m.email, ''), m.user_id::text),
			       COALESCE(m.email, '')
			FROM duty_registrations b
			JOIN duty_slots s ON s.id = b.slot_id AND s.room_id = b.room_id AND s.organization_id = b.organization_id
			JOIN rooms r ON r.id = b.room_id AND r.organization_id = b.organization_id AND r.is_active
			JOIN organizations o ON o.id = b.organization_id AND o.is_active
			JOIN organization_members m ON m.organization_id = b.organization_id AND m.user_id = b.user_id
			WHERE b.id = $1 AND b.user_id = $2 AND b.room_id = $3 AND b.status = 'BOOKED' AND s.is_active
			FOR UPDATE OF b
		`, req.RegistrationID, userID, roomID, now).Scan(&orgID, &inWindow, &name, &email)
		if err == sql.ErrNoRows {
			c.JSON(http.StatusForbidden, gin.H{"error": "Bạn cần đăng ký ca còn hiệu lực tại phòng này."})
			return
		}
		if err != nil {
			fail()
			return
		}

		staffID := strconv.FormatInt(userID, 10)
		shift := model.DutyShiftRecord{
			OrganizationID: orgID, RoomID: roomID, DutyStaffID: staffID,
			DutyStaffName: name, DutyStaffEmail: email, StartTime: now, Status: "ACTIVE",
		}
		err = tx.QueryRowContext(ctx, `
			SELECT id, duty_staff_name, COALESCE(duty_staff_email, ''), start_time, status, created_at
			FROM duty_shift_records WHERE registration_id = $1
		`, req.RegistrationID).Scan(&shift.ID, &shift.DutyStaffName, &shift.DutyStaffEmail, &shift.StartTime, &shift.Status, &shift.CreatedAt)
		switch err {
		case nil:
			if shift.Status != "ACTIVE" {
				c.JSON(http.StatusConflict, gin.H{"error": "Ca này đã kết thúc."})
				return
			}
		case sql.ErrNoRows:
			if !inWindow {
				c.JSON(http.StatusConflict, gin.H{"error": "Chỉ có thể bắt đầu trong khung giờ đã đăng ký."})
				return
			}
			var active bool
			if err := tx.QueryRowContext(ctx, `
				SELECT EXISTS(SELECT 1 FROM duty_shift_records WHERE duty_staff_id = $1 AND status = 'ACTIVE')
			`, staffID).Scan(&active); err != nil {
				fail()
				return
			}
			if active {
				c.JSON(http.StatusConflict, gin.H{"error": "Hãy kết thúc ca đang trực trước khi bắt đầu ca mới."})
				return
			}
			err = tx.QueryRowContext(ctx, `
				INSERT INTO duty_shift_records
					(organization_id, room_id, duty_staff_id, duty_staff_name, duty_staff_email, start_time, status, registration_id)
				VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7)
				RETURNING id, created_at
			`, orgID, roomID, staffID, name, email, now, req.RegistrationID).Scan(&shift.ID, &shift.CreatedAt)
			if err != nil {
				fail()
				return
			}
		default:
			fail()
			return
		}
		if err := tx.Commit(); err != nil {
			fail()
			return
		}
		c.JSON(http.StatusOK, struct {
			model.DutyShiftRecord
			Success bool  `json:"success"`
			ShiftID int64 `json:"shift_id"`
		}{DutyShiftRecord: shift, Success: true, ShiftID: shift.ID})
	}
}

// HandleEndShift ends an active duty shift.
// POST /api/v1/rooms/:room_id/shift/end
func HandleEndShift(db *sql.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		roomID := c.Param("room_id")
		var req model.EndShiftRequest
		_ = c.ShouldBindJSON(&req)

		if req.DutyStaffID == "" {
			if uid, ok := c.Get("user_id"); ok {
				req.DutyStaffID = fmt.Sprintf("%v", uid)
			}
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()

		now := time.Now().UTC()

		var shiftID int64
		var startTime time.Time
		var staffName string

		// Look for active shift to close
		var queryErr error
		if req.DutyStaffID != "" && req.DutyStaffID != "0" {
			queryErr = db.QueryRowContext(ctx, `
				SELECT id, start_time, duty_staff_name FROM duty_shift_records
				WHERE room_id = $1 AND duty_staff_id = $2 AND status = 'ACTIVE'
				ORDER BY start_time DESC LIMIT 1
			`, roomID, req.DutyStaffID).Scan(&shiftID, &startTime, &staffName)
		} else {
			// Close latest active shift in room if staff ID not specified
			queryErr = db.QueryRowContext(ctx, `
				SELECT id, start_time, duty_staff_name FROM duty_shift_records
				WHERE room_id = $1 AND status = 'ACTIVE'
				ORDER BY start_time DESC LIMIT 1
			`, roomID).Scan(&shiftID, &startTime, &staffName)
		}

		if queryErr == sql.ErrNoRows {
			c.JSON(http.StatusOK, gin.H{
				"success": true,
				"message": "No active shift found to end",
			})
			return
		}
		if queryErr != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "query error: " + queryErr.Error()})
			return
		}

		durationSec := int64(now.Sub(startTime).Seconds())
		_, err := db.ExecContext(ctx, `
			UPDATE duty_shift_records
			SET end_time = $1, status = 'COMPLETED'
			WHERE id = $2
		`, now, shiftID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update shift: " + err.Error()})
			return
		}

		c.JSON(http.StatusOK, gin.H{
			"success":          true,
			"shift_id":         shiftID,
			"room_id":          roomID,
			"duty_staff_name":  staffName,
			"start_time":       startTime,
			"end_time":         now,
			"duration_seconds": durationSec,
			"status":           "COMPLETED",
		})
	}
}

// HandleGetCurrentShift returns the active shift in the room if any.
// GET /api/v1/rooms/:room_id/shift/current
func HandleGetCurrentShift(db *sql.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		roomID := c.Param("room_id")
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()

		var record model.DutyShiftRecord
		var endTime sql.NullTime
		err := db.QueryRowContext(ctx, `
			SELECT id, organization_id, room_id, duty_staff_id, duty_staff_name, COALESCE(duty_staff_email, ''), start_time, end_time, status
			FROM duty_shift_records
			WHERE room_id = $1 AND status = 'ACTIVE'
			ORDER BY (duty_staff_id = $2) DESC, start_time DESC LIMIT 1
		`, roomID, strconv.FormatInt(c.GetInt64("user_id"), 10)).Scan(
			&record.ID, &record.OrganizationID, &record.RoomID,
			&record.DutyStaffID, &record.DutyStaffName, &record.DutyStaffEmail,
			&record.StartTime, &endTime, &record.Status,
		)

		if err == sql.ErrNoRows {
			c.JSON(http.StatusOK, gin.H{"has_active_shift": false})
			return
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}

		if endTime.Valid {
			record.EndTime = &endTime.Time
		}
		record.DurationSeconds = int64(time.Now().UTC().Sub(record.StartTime).Seconds())

		c.JSON(http.StatusOK, gin.H{
			"has_active_shift": true,
			"shift":            record,
		})
	}
}

// Helper to convert string to int64 safely
func toInt64(s string) int64 {
	v, _ := strconv.ParseInt(s, 10, 64)
	return v
}
