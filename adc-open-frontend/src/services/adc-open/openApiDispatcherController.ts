// @ts-ignore
/* eslint-disable */
import { request } from "@umijs/max";

/** 此处后端没有提供注释 GET /open/&#42;&#42; */
export async function dispatch(options?: { [key: string]: any }) {
  return request<string>("/open/**", {
    method: "GET",
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 PUT /open/&#42;&#42; */
export async function dispatch2(options?: { [key: string]: any }) {
  return request<string>("/open/**", {
    method: "PUT",
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 POST /open/&#42;&#42; */
export async function dispatch1(options?: { [key: string]: any }) {
  return request<string>("/open/**", {
    method: "POST",
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 DELETE /open/&#42;&#42; */
export async function dispatch3(options?: { [key: string]: any }) {
  return request<string>("/open/**", {
    method: "DELETE",
    ...(options || {}),
  });
}

/** 此处后端没有提供注释 PATCH /open/&#42;&#42; */
export async function dispatch4(options?: { [key: string]: any }) {
  return request<string>("/open/**", {
    method: "PATCH",
    ...(options || {}),
  });
}
