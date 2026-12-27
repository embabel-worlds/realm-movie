// The methods of this realm's types. The types themselves (identity, properties, edges, user
// anchors) are declared in types/movies.yml, and dist/manifest.json lists every method below with
// the description and the schemas a caller sees: change a method here and there together.
import { Entity } from "@embabel/realm-types";

// ─── Data shapes ────────────────────────────────────────────────────────────
// Plain records the methods read or write. They have no behaviour and are not nodes, so
// they stay interfaces. The NODE types are declared in types/movies.yml.

/**
 * The slice `Movie.rate` writes when creating a rating. Distinct from the `MovieRating`
 * node type: this is an input record, that is a graph node with identity and edges.
 */
export interface MovieRatingInput {
  /** Identity key — `<raterId>::<imdbId>`, so two people rating the same film are distinct rows. */
  ratingKey: string;
  /** The rater's Person id (the current user's id for their own ratings). */
  raterId: string;
  /** The rater's display name, denormalised for cheap recall. */
  raterName?: string;
  /** IMDb id of the rated Movie (same value as Movie.imdbId) — a property, not the identity by itself. */
  imdbId: string;
  /** Title, denormalised for cheap recall without a join. */
  title?: string;
  /** Score from 1 (terrible) to 10 (masterpiece). Whole numbers only. */
  rating: number;
  /** Optional one-line reaction in the rater's own words. */
  notes?: string;
  /** Optional ISO-8601 date the movie was watched. */
  watchedOn?: string;
}

/** The persisted per-user record behind the "Want to See" list. */
export interface MovieWatchlistInput {
  /** Identity key — `<userId>::<imdbId>`, so saving twice updates one entry. */
  watchlistKey: string;
  /** Current user's graph id. */
  userId: string;
  /** IMDb id of the saved Movie. */
  imdbId: string;
  /** Film metadata denormalised so listing the watchlist is an immediate stored-data read. */
  title: string;
  year?: number;
  director?: string;
  genre?: string;
  poster?: string;
  plot?: string;
  /** ISO-8601 timestamp when the film was most recently saved. */
  addedOn: string;
}

/** The current user's country for streaming availability lookups. */
export interface MovieStreamingPreferencesInput {
  /** Identity key: the current user's graph id, so there is one preferences record per user. */
  preferencesFor: string;
  /** ISO-3166 alpha-2 country code, lowercase (for example `au` or `us`). */
  countryCode: string;
  /** Display name retained for immediate UI and conversational recall. */
  countryName: string;
  /** ISO-8601 timestamp of the most recent change. */
  updatedAt: string;
}

/** The current user's identity, read from the scoped graph to attribute their own ratings. */
export interface CurrentUser {
  id?: string;
  name?: string;
}

/** One way to watch a title, as returned per country by Streaming Availability. */
export interface StreamingOption {
  service?: { id?: string; name?: string };
  /** `subscription` | `rent` | `buy` | `free` | `addon`. */
  type?: string;
  /** Deep link to the title on the service. */
  link?: string;
  /** Trailer URL, when the service provides one. */
  videoLink?: string;
}

/** A Streaming Availability "show" record — the slice the pack reads. */
export interface StreamingShow {
  imdbId?: string;
  title?: string;
  /** Streaming options keyed by ISO-3166 alpha-2 country code (e.g. `us`, `au`). */
  streamingOptions?: Record<string, StreamingOption[]>;
}

/** An OMDb movie record. OMDb returns Title-cased keys; this is the slice the pack reads. */
export interface OmdbMovie {
  Title?: string;
  Year?: string;
  Rated?: string;
  Runtime?: string;
  Genre?: string;
  Director?: string;
  Plot?: string;
  Poster?: string;
  imdbRating?: string;
  imdbID?: string;
}

/** What the workspace repository returns when a MovieRating is created or updated. */
export interface RatingEntry {
  id: string;
}

/**
 * The gateway ops `Movie` calls, typed. Until the host's fully-typed `GatewayContext` is
 * generated, a realm types the slice it uses itself and reads it through {@link Movie.api},
 * so method bodies and return types are fully typed (no `unknown`).
 */
interface MovieGateway {
  streamingAvailability: { getShow(args: { id: string; country: string }): Promise<StreamingShow> };
  omdb: { getMovie(args: { i: string; plot: string }): Promise<OmdbMovie> };
  repository: {
    createEntry(args: { type: string; data: MovieRatingInput | MovieWatchlistInput }): Promise<RatingEntry>;
  };
  kg: { query(args: { cypher: string; params: string }): Promise<{ rows?: CurrentUser[] } | CurrentUser[]> };
}

// ─── The types' methods ─────────────────────────────────────────────────────

/** A film, keyed by IMDb id. The fields below are the ones its methods read. */
export class Movie extends Entity {
  declare imdbId: string;
  declare title: string;
  declare year: number;
  declare genre: string;
  declare director: string;
  declare plot: string;
  declare poster: string;

  /** The injected gateway, typed to the ops this realm uses. */
  private get api(): MovieGateway {
    return this.gateway as unknown as MovieGateway;
  }

  /**
   * Where this movie is streaming in a country (ISO-3166 alpha-2, lowercase — e.g. 'us', 'au').
   */
  async streaming(args: { country: string }): Promise<StreamingShow> {
    return this.api.streamingAvailability.getShow({ id: this.imdbId, country: args.country });
  }

  /**
   * Fresh OMDb metadata (full plot, ratings, runtime) for this movie.
   */
  async details(): Promise<OmdbMovie> {
    return this.api.omdb.getMovie({ i: this.imdbId, plot: "full" });
  }

  /**
   * Record the CURRENT USER's rating of this movie (1–10). Recording IS making the link:
   * createEntry against MovieRating auto-emits (me)-[:RATED]->(MovieRating) — and `me` is
   * also a Person, so it reads uniformly with other people's ratings. Identity is
   * `<myId>::<imdbId>`, so a re-rate updates in place. The same gateway op the card's star
   * widget calls. (Attributing a rating to ANOTHER person is a separate flow that resolves
   * that person and links their node.)
   */
  async rate(args: { rating: number; notes?: string; watchedOn?: string }): Promise<RatingEntry> {
    const me = await this.currentUser();
    const raterId = me.id || "";
    const data: MovieRatingInput = {
      ratingKey: `${raterId}::${this.imdbId}`,
      raterId,
      raterName: me.name,
      imdbId: this.imdbId,
      title: this.title,
      rating: args.rating,
      notes: args.notes,
      watchedOn: args.watchedOn,
    };
    return this.api.repository.createEntry({ type: "MovieRating", data });
  }

  /**
   * Put this film on the CURRENT USER's persistent "Want to See" list. Identity is
   * `<myId>::<imdbId>`, so saving it again refreshes the same node rather than duplicating it.
   */
  async saveForLater(): Promise<RatingEntry> {
    const me = await this.currentUser();
    const userId = me.id || "";
    if (!userId) throw new Error("The current user could not be resolved.");
    const data: MovieWatchlistInput = {
      watchlistKey: `${userId}::${this.imdbId}`,
      userId,
      imdbId: this.imdbId,
      title: this.title,
      year: this.year,
      director: this.director,
      genre: this.genre,
      poster: this.poster,
      plot: this.plot,
      addedOn: new Date().toISOString(),
    };
    return this.api.repository.createEntry({ type: "MovieWatchlistEntry", data });
  }

  /** The current user's own Person id + name, read from the scoped graph. */
  private async currentUser(): Promise<CurrentUser> {
    const res = await this.api.kg.query({
      cypher: "MATCH (me:AssistantUser) RETURN me.id AS id, me.name AS name LIMIT 1",
      params: JSON.stringify({}),
    });
    const rows = Array.isArray(res) ? res : res.rows || [];
    return rows[0] || {};
  }
}

// The realm's other types have no methods of their own, only the graph walk every type inherits:
// `rating.neighbors({ hops: 2 })`.

export class StreamingService extends Entity {}

export class UserStreamingSubscription extends Entity {}

export class MovieStreamingPreferences extends Entity {}

export class MovieTasteSummary extends Entity {}

export class MovieRating extends Entity {}

export class MovieWatchlistEntry extends Entity {}

export class MovieReview extends Entity {}
