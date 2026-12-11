package main

import (
	"gooava/api"
	"gooava/config"
	"gooava/internal/db"
	"gooava/internal/logging"
	"gooava/internal/models"
	"gooava/repo"
	"log"
	"net/http"
	"os"
	"runtime/debug"

	"github.com/joho/godotenv"
)

func main() {
	if err := logging.Init("logs"); err != nil {
		log.Printf("ERROR initializing error logger: %v", err)
	}
	defer func() {
		if value := recover(); value != nil {
			log.Printf("ERROR panic: %v\n%s", value, debug.Stack())
			panic(value)
		}
	}()

	// set up the db
	conn, err := db.DBConnection()

	// there is no point to continue after this if the db fails
	if err != nil {
		panic(err)
	}

	dbConfig := db.NewDBConnection(conn)
	defer dbConfig.Conn.Close()

	// set up the app
	// .env is optional: Docker containers receive all config as real env vars
	// from docker-compose, so a missing file is not an error
	_ = godotenv.Load()
	env := os.Getenv("ENV")
	appConfig := config.NewAppConfig(env)

	appRepo := repo.NewAppRepo(appConfig, dbConfig)

	// pass repo to all necessary components
	api.SetRouterConfig(appRepo)
	models.SetModelsConfig(appRepo)

	// bill reminder emails run in-process — the container is always up on the VPS,
	// so they go out even when nobody loads the app
	models.StartBillReminderLoop()

	// inizialize the server
	server := &http.Server{
		Addr:           ":8016",
		Handler:        api.Router(),
		MaxHeaderBytes: 5 << 20,
	}

	err = server.ListenAndServe()
	if err != nil {
		log.Fatalf("Error starting server: %v", err)
		os.Exit(1)
	}
}
