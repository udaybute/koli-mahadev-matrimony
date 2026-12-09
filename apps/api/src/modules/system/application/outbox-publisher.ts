export interface PublishedEvent {
  id: string;
  aggregateType: string;
  aggregateId: string;
  type: string;
  payload: unknown;
}

/** Port: where relayed events go. The BullMQ implementation is wired in SystemModule. */
export interface EventPublisher {
  publish(event: PublishedEvent): Promise<void>;
}
export const EVENT_PUBLISHER = Symbol('EVENT_PUBLISHER');
export const DOMAIN_EVENTS_QUEUE = 'domain-events';
