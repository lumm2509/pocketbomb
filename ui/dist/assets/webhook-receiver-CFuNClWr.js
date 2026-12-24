import{An as e,xn as t}from"./index-CufQnJXx.js";import{t as n}from"./json-view-section-CqY94loo.js";import{r}from"./modals-Gso3uylA.js";import{i,n as a,r as o,t as s}from"./tabs-DtQJri-E.js";var c=[{title:`Node.js`,code:`import crypto from "node:crypto";
import express from "express";

const app = express();
const secret = process.env.PB_WEBHOOK_SECRET;
const seen = new Set(); // use a persistent store in production

// note: the signature is calculated from the RAW body
app.post("/webhooks/pocketbase", express.raw({ type: "*/*" }), (req, res) => {
    const expected = crypto.createHmac("sha256", secret).update(req.body).digest();
    const provided = Buffer.from(req.get("X-PB-Hmac-Sha256") || "", "base64");

    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
        return res.sendStatus(401);
    }

    const eventId = req.get("X-PB-Event-Id");
    if (seen.has(eventId)) {
        return res.sendStatus(200); // already processed
    }
    seen.add(eventId);

    const topic = req.get("X-PB-Topic");
    const event = JSON.parse(req.body.toString("utf8"));
    console.log(topic, eventId, event.record?.id);

    res.sendStatus(200);
});

app.listen(3000);`},{title:`Go`,code:`package main

import (
    "crypto/hmac"
    "crypto/sha256"
    "encoding/base64"
    "encoding/json"
    "io"
    "log"
    "net/http"
    "os"
    "sync"
)

func main() {
    secret := []byte(os.Getenv("PB_WEBHOOK_SECRET"))
    var seen sync.Map // use a persistent store in production

    http.HandleFunc("POST /webhooks/pocketbase", func(w http.ResponseWriter, r *http.Request) {
        body, err := io.ReadAll(io.LimitReader(r.Body, 10<<20))
        if err != nil {
            http.Error(w, "bad request", http.StatusBadRequest)
            return
        }

        // (or use webhooks.Verify(r, secret) from "github.com/lumm2509/pocketbomb/tools/webhooks")
        mac := hmac.New(sha256.New, secret)
        mac.Write(body)
        provided, _ := base64.StdEncoding.DecodeString(r.Header.Get("X-PB-Hmac-Sha256"))
        if !hmac.Equal(mac.Sum(nil), provided) {
            http.Error(w, "invalid signature", http.StatusUnauthorized)
            return
        }

        eventId := r.Header.Get("X-PB-Event-Id")
        if _, dup := seen.LoadOrStore(eventId, true); dup {
            w.WriteHeader(http.StatusOK) // already processed
            return
        }

        var event map[string]any
        _ = json.Unmarshal(body, &event)
        log.Println(r.Header.Get("X-PB-Topic"), eventId)

        w.WriteHeader(http.StatusOK)
    })

    log.Fatal(http.ListenAndServe(":3000", nil))
}`},{title:`PHP`,code:`<?php
$secret = getenv('PB_WEBHOOK_SECRET');
$body = file_get_contents('php://input'); // raw body

$expected = base64_encode(hash_hmac('sha256', $body, $secret, true));
$provided = $_SERVER['HTTP_X_PB_HMAC_SHA256'] ?? '';

if (!hash_equals($expected, $provided)) {
    http_response_code(401);
    exit;
}

$eventId = $_SERVER['HTTP_X_PB_EVENT_ID'] ?? '';
// dedupe by $eventId (e.g. unique db index) ...

$event = json_decode($body, true);
http_response_code(200);`},{title:`Payload`,code:`// collection topics (e.g. posts.update)
{
    "action": "update",
    "collectionId": "pbc_1234567890",
    "collectionName": "posts",
    "record": { "id": "...", "title": "...", ... }, // honors the "Payload fields" option
    "changedFields": ["title"], // update only
    "authMethod": "password"    // auth only
}

// custom topics - the payload passed to app.Webhooks().Trigger(ctx, topic, payload)`}],l=e(),u=()=>{let{t:e}=t(),u={"X-PB-Hmac-Sha256":e(`Base64 HMAC-SHA256 signature of the raw request body.`),"X-PB-Event-Id":e(`Event id, the same across the retries and redeliveries (use it to discard the duplicates).`),"X-PB-Webhook-Id":e(`Delivery id.`),"X-PB-Topic":e(`Topic of the event, e.g. posts.create.`),"X-PB-Triggered-At":e(`Date of the event.`),"X-PB-Api-Version":e(`Version of the payload.`),"X-PB-Test":e(`"true" for the test deliveries.`)};return l.jsxs(r,{className:`max-w-3xl`,children:[l.jsx(r.Header,{title:e(`Receive webhooks`)}),l.jsxs(r.Body,{className:`space-y-4`,children:[l.jsx(`p`,{children:e(`Respond with any 2xx status within the configured timeout. Any other response is retried with an exponential backoff. An event could be delivered more than once.`)}),l.jsx(`dl`,{className:`divide-y rounded-lg border`,children:Object.entries(u).map(([e,t])=>l.jsxs(`div`,{className:`grid grid-cols-[160px_1fr] gap-3 px-3 py-2`,children:[l.jsx(`dt`,{children:l.jsx(`code`,{className:`text-xs`,children:e})}),l.jsx(`dd`,{children:t})]},e))}),l.jsxs(s,{defaultValue:c[0].title,children:[l.jsx(o,{children:c.map(({title:e})=>l.jsx(i,{value:e,children:e},e))}),c.map(({title:e,code:t})=>l.jsx(a,{value:e,children:l.jsx(n,{data:t,maxHeight:`none`})},e))]})]})]})};export{u as Component};