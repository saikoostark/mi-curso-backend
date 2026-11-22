import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/**
 * Serves the OpenAPI document and Swagger UI at `/docs`.
 *
 * The document is generated from controller decorators and DTO metadata. Two
 * security schemes are registered: the access-token bearer header used by most
 * routes, and the refresh-token cookie used only by `POST /auth/refresh`.
 *
 * @param app - Configured Nest application.
 * @param refreshCookieName - Name of the httpOnly refresh-token cookie.
 */
export function setupSwagger(
  app: INestApplication,
  refreshCookieName: string,
): void {
  const config = new DocumentBuilder()
    .setTitle('Mi Curso API')
    .setDescription(
      'Course-management backend. Successful responses use `{ success, data }`; ' +
        'paged lists put the rows under `data.page` and metadata under ' +
        '`data.pagination`. Errors use `{ success: false, error }`.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Access token returned by login/refresh.',
      },
      'access-token',
    )
    .addCookieAuth(
      refreshCookieName,
      { type: 'apiKey', in: 'cookie' },
      'refresh-cookie',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  markUserAgentHeadersOptional(document);
  SwaggerModule.setup('docs', app, document, {
    swaggerOptions: { persistAuthorization: true },
  });
}

/**
 * Corrects the `user-agent` header parameters in the generated document.
 *
 * `@nestjs/swagger` hard-codes `selfRequired: true` for `@Headers()`
 * parameters, so every route reading the header advertises it as required even
 * though the handlers accept it as optional (`userAgent?: string`) and store
 * `null` when missing. `@ApiHeader({ required: false })` cannot override the
 * scanned parameter, so the flag is fixed on the document itself.
 *
 * @param document - OpenAPI document produced by `SwaggerModule`.
 */
function markUserAgentHeadersOptional(
  document: ReturnType<typeof SwaggerModule.createDocument>,
): void {
  for (const path of Object.values(document.paths)) {
    for (const operation of Object.values(path)) {
      const parameters = (
        operation as { parameters?: Array<Record<string, unknown>> }
      ).parameters;
      if (!Array.isArray(parameters)) {
        continue;
      }
      for (const parameter of parameters) {
        if (parameter.in === 'header' && parameter.name === 'user-agent') {
          parameter.required = false;
        }
      }
    }
  }
}
